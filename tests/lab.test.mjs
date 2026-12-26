import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,starter,samples,LabError} from '../src/lab-compiler.ts'
import {idle,MAX_SHOTS} from '../src/abilities.ts'
import {createLab,create,step} from '../src/world.ts'

const setup=(source=starter)=>createLab(compile(source))
const frame=(w,fire=true,cursor={x:304,y:40},aim=0)=>step(w,{0:{...idle,aim,fire,cursor}})

test('Lab JS builds serializable operations with line numbers and rejects unsupported code',()=>{
  for(const [,source] of samples)assert.deepEqual(JSON.parse(JSON.stringify(compile(source))),compile(source))
  for(const [text,line] of [
    ['while (true) {}',1],['document.body.remove()',1],['let rocket\nfetch("a")',2],
    [starter.replace('220','0'),5],[starter.replace('40','Infinity'),6],
    [starter.replace('180','99999'),11],[starter.replace('360','361'),15],
    [starter.replace('8,','1,'),15],[starter.replace('8,','8 + 1,'),15],
    [starter.replace('input.cursor','self.hp'),11],[starter.replace('speed:', 'get speed() {}, speed:'),5],
    [starter.replace('split(8','split('),15],[starter.replace('LMB','Space'),3],
    [starter.replace('  rocket.split','  self.hp = 5\n  rocket.split'),15],
    [starter+'\n'.padEnd(8193,' '),1]
  ])assert.throws(()=>compile(text),e=>e instanceof LabError&&e.line===line,text)
})

test('one launch, bounded steering from projectile position, conserved odd remainder and lifetime',()=>{
  const w=setup()
  frame(w)
  assert.equal(w.heroes[0].energy,60)
  assert.equal(w.shots.length,1)
  for(let i=1;i<=10;i++){
    frame(w,true,{x:-145,y:400})
    assert.ok(Math.abs(w.shots[0].aim-i*Math.PI/60)<1e-8)
  }
  assert.equal(w.shots[0].power,39)
  frame(w,false)
  assert.equal(w.shots.length,8)
  assert.equal(w.shots.reduce((n,s)=>n+s.power,0),39)
  assert.equal(new Set(w.shots.map(s=>s.aim)).size,8)
  assert.ok(w.shots.every(s=>s.owner===0&&!s.handle&&s.life===59))
  frame(w,false)
  assert.ok(!w.effects.some(e=>e.kind==='split'))
})

test('changing event order and parameters changes play, release after impact is harmless',()=>{
  const w=setup(samples[2][1])
  frame(w)
  assert.equal(w.shots.length,7)
  assert.ok(w.shots.every(s=>s.power===5))
  const hit=setup()
  for(let i=0;i<100;i++)frame(hit)
  assert.equal(hit.heroes[1].hp,60)
  frame(hit,false)
  assert.equal(hit.shots.length,0)
  assert.equal(hit.lab.error,'')
  const wall=setup()
  for(let i=0;i<100;i++)frame(wall,true,{x:-145,y:-400},-Math.PI/2)
  assert.equal(wall.shots.length,0)
})

test('Lab rolls back whole events on energy or quota errors, never affects regular range',()=>{
  const w=setup(samples[2][1].replace('35','5'))
  frame(w)
  assert.match(w.lab.error,/Строка 9.*осталось 5/)
  assert.equal(w.heroes[0].energy,100)
  assert.deepEqual(w.shots,[])
  const full=setup()
  frame(full)
  while(full.shots.length<MAX_SHOTS)full.shots.push({...full.shots[0],handle:undefined})
  frame(full,false)
  assert.match(full.lab.error,/Строка 15.*36/)
  assert.equal(full.shots.length,36)
  const low=setup()
  low.heroes[0].energy=2
  frame(low)
  assert.match(low.lab.error,/Строка 4.*40/)
  assert.equal(low.shots.length,0)
  const normal=create(undefined,'range')
  frame(normal)
  assert.equal(normal.shots.length,3)
})

test('Lab input replay is independent of player order, wraps angles by the shortest arc',()=>{
  const a=setup(),b=setup()
  for(let i=0;i<600;i++){
    for(const w of [a,b]){
      if(w===b)w.heroes.reverse()
      frame(w,i%71<48,{x:-330,y:39+Math.sin(i/15)},Math.PI-.01)
      if(i===1)assert.ok(w.shots[0].aim>Math.PI)
      assert.ok(w.shots.length<=MAX_SHOTS)
    }
    assert.deepEqual(a,b)
  }
})

test('Lab shares the energy pool across handles and preserves old shots on rejected reassignment',()=>{
  const w=setup(`let a, b
on.press("LMB", () => {
  a = projectile.create({speed: 180, energy: 30})
  b = projectile.create({speed: 120, energy: 40})
})
on.hold("LMB", () => {
  a.turnToward(input.cursor, 360)
  b = projectile.create({speed: 220, energy: 40})
})`)
  frame(w)
  assert.equal(w.heroes[0].energy,30)
  frame(w,true,{x:10,y:290})
  assert.match(w.lab.error,/Строка 8/)
  assert.equal(w.heroes[0].energy,30.25)
  assert.deepEqual(w.shots.map(s=>[s.handle,s.aim,s.power]),[['a',0,30],['b',0,40]])
})

test('limits are enforced again on the simulation side, including queued reservations',()=>{
  const w=setup()
  w.lab.program.ops[0].energy=-1
  frame(w)
  assert.equal(w.heroes[0].energy,100)
  assert.equal(w.shots.length,0)
  const other=setup()
  frame(other)
  const packet={...other.shots[0],split:true}
  other.queue.push({owner:0,due:100,delay:99,packets:Array(15).fill(packet)})
  frame(other,false)
  assert.match(other.lab.error,/Лимит 36/)
  assert.equal(other.shots.length,1)
  assert.equal(other.shots[0].power,40)
})
