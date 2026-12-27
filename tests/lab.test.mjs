import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,starter,samples,LabError} from '../src/lab-compiler.ts'
import {idle,MAX_SHOTS} from '../src/abilities.ts'
import {FUSE} from '../src/lab.ts'
import {createBattle,createLab,create,step} from '../src/world.ts'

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
    [starter.replace('split(8','split('),15],[starter.replace('LMB','Enter'),3],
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

const sample=name=>samples.find(([label])=>label===name)[1]
const mine=sample('Мина'),guided=sample('Самонаведение'),timer=sample('Залп по таймеру')

test('each parent has an independent clock, and fragments cannot run tick again',()=>{
  const w=setup(timer)
  for(let i=0;i<42;i++)frame(w,i===0||i===12)
  assert.equal(w.shots.length,2)
  assert.equal(w.shots[0].handle,undefined)
  frame(w,false)
  assert.equal(w.shots.length,8)
  assert.equal(w.shots.filter(s=>s.born!==undefined).length,1)
  assert.equal(w.shots.reduce((sum,s)=>sum+s.power,0),84)
  for(let i=0;i<12;i++)frame(w,false)
  assert.equal(w.shots.length,14)
  assert.ok(w.shots.every(s=>s.power===6&&s.born===undefined))
  assert.equal(w.lab.error,'')
})

test('a stopped mine pays once for braking and detects a moving bot after release',()=>{
  const w=setup(mine)
  for(let i=0;i<51;i++)frame(w,i===0,undefined,.72)
  const p=w.shots[0].p
  assert.equal(w.shots[0].power,45)
  for(let i=0;i<16;i++){
    step(w,{})
    assert.deepEqual(w.shots[0].p,p)
    assert.equal(w.shots[0].power,i===15?42:43)
    assert.equal(w.shots[0].sensor.radius,105)
  }
  while(w.shots.length&&w.tick<241)step(w,{})
  assert.ok(w.effects.some(e=>e.kind==='blast'))
  assert.equal(w.heroes[2].hp,67)
  assert.equal(w.heroes[0].hp,100)
  assert.equal(w.lab.error,'')
})

test('sensor ignores hidden, protected, dead and distant targets, then steers to the visible one',()=>{
  const w=setup(guided.replace('185','320'))
  const [me,hidden,bot,far]=w.heroes
  me.p={x:60,y:-220}
  hidden.p={x:256,y:-220}
  bot.dead=100
  far.p={x:60,y:200}
  frame(w,true)
  assert.equal(w.shots[0].sensor.target,undefined)
  assert.equal(w.shots[0].aim,0)
  far.p={x:60,y:0}
  far.shield=2
  frame(w,false)
  assert.equal(w.shots[0].sensor.target,undefined)
  step(w,{})
  assert.deepEqual(w.shots[0].sensor.target,far.p)
  assert.ok(Math.abs(w.shots[0].aim-4*Math.PI/180)<1e-8)
})

test('unsupported conditions, writes, sensor ranges and tick creation fail at compilation',()=>{
  for(const s of [
    mine.replace('>= 850','< 100'),mine.replace('850','4000'),
    mine.replace('p.stop()','p.hp = 0'),mine.replace('p.stop()','mine.stop()'),
    mine.replace('105','0'),mine.replace('p.stop()','mine = projectile.create({speed:100,energy:1})'),
    mine.replace('p.burst()','p.burst(); else p.stop()'),
    guided.replace('185','321'),guided.replace('p.nearest','missile.nearest')
  ])assert.throws(()=>compile(s),e=>e instanceof LabError&&e.line>=9)
})

test('a failed tick rolls back scanning and braking but other shots still act',()=>{
  const w=setup(`let a,b
on.press("LMB", () => {
  a = projectile.create({speed:100,energy:2})
  b = projectile.create({speed:100,energy:12})
})
on.tick(p => {
  p.stop()
  if(p.near(100)) p.burst()
})`)
  frame(w)
  assert.match(w.lab.error,/Строка 8.*сенсор/)
  assert.equal(w.shots[0].power,2)
  assert.ok(w.shots[0].p.x>w.heroes[0].p.x)
  assert.equal(w.shots[1].power,10)
  assert.equal(w.shots[1].speed,0)
})

test('autonomous programs replay identically with reordered heroes',()=>{
  for(const source of [mine,guided,timer]){
    const a=setup(source),b=setup(source)
    for(let i=0;i<360;i++){
      b.heroes.reverse()
      for(const w of [a,b])frame(w,i%75===0,undefined,i%3*.36)
      assert.deepEqual(a,b)
    }
  }
})

test('two abilities of the plan need no engine changes: a closing fan and a delayed burst after a dash',()=>{
  const names=['a','b','c','d','e'],fan=compile(`let ${names}
on.press("LMB", () => {
${names.map((n,i)=>`  ${n} = projectile.create({speed: 400, energy: 9, angle: ${-60+i*30}})`).join('\n')}
})
on.tick(p => { if (p.age >= 250) p.turnToward(input.cursor, 250) })`)
  const w=createLab(fan),cursor={x:255,y:40},spread=()=>Math.max(...w.shots.map(s=>s.p.y))-Math.min(...w.shots.map(s=>s.p.y))
  w.heroes[1].p=w.heroes[1].prev={x:-500,y:40};w.heroes[2].dead=1e6;w.heroes.splice(3)
  const input={...idle,cursor}
  step(w,{0:{...input,fire:true}})
  assert.deepEqual(w.shots.map(s=>Math.round(s.aim*180/Math.PI)),[-60,-30,0,30,60])
  let open=0,closed=Infinity
  for(let i=0;i<75;i++){
    step(w,{0:input})
    if(spread()>open){open=spread();closed=open}
    closed=Math.min(closed,spread())
  }
  assert.equal(w.shots.length,5)
  assert.ok(open>200&&closed<open*.2,open+' → '+closed)

  const pulse=createLab(compile(`let m
on.press("Space", () => {
  m = projectile.create({speed: 80, energy: 35})
  m.stop()
  self.dash("move", 160)
})
on.tick(p => { if (p.age >= 600) p.burst() })`)),start=pulse.heroes[0].p
  let blast
  for(let i=0;i<60;i++){
    step(pulse,{0:{...idle,dash:i===0}})
    blast??=pulse.effects.find(e=>e.kind==='blast')&&{i,p:pulse.effects.find(e=>e.kind==='blast').p}
  }
  assert.ok(Math.abs(blast.i-36-FUSE)<=1)
  assert.ok(Math.hypot(blast.p.x-start.x,blast.p.y-start.y)<3&&pulse.heroes[0].p.x>start.x+150)
})

test('the range names the commands that worked in a step, other battles do not collect them',()=>{
  const code=`let a, b
on.press("LMB", () => {
  a = projectile.create({speed: 300, energy: 40})
  b.stop()
})
on.hold("LMB", () => a.turnToward(input.cursor, 180))
on.tick(p => {
  if (p.age >= 100) p.stop()
  if (p.near(40)) p.burst()
})
on.release("LMB", () => a.split(8, 360))
on.press("Space", () => {
  self.dash("aim", 80)
  b = projectile.create({speed: 300, energy: 100})
})
on.hit(p => p.slow(20, 500))`
  const w=createLab(compile(code)),lines=()=>w.lab.ran.map(i=>w.lab.program.ops[i].line)
  const go=(input={})=>{step(w,{0:{...idle,cursor:{x:0,y:300},...input}});return lines()}
  for(const h of w.heroes)if(h.id)h.dead=1e6
  // Nothing to stop yet, so that command is not in the list.
  assert.deepEqual(go({fire:true}),[3])
  assert.deepEqual(go({fire:true}),[6])
  for(let i=0;i<4;i++)go({fire:true})
  assert.deepEqual(go({fire:true}),[6,8],'the timer has come')
  assert.deepEqual(go({fire:true}),[6],'an object that stands is not stopped again')
  assert.deepEqual(go(),[11])
  assert.deepEqual(go(),[])
  // A refused event did nothing at all.
  assert.deepEqual(go({dash:true}),[])
  assert.match(w.lab.error,/Строка 14/)
  const hit=createLab(compile(code.replace('  if (p.near(40)) p.burst()\n','')))
  hit.heroes[0].p=hit.heroes[0].prev={x:hit.heroes[1].p.x-60,y:hit.heroes[1].p.y}
  let seen=false
  for(let i=0;i<20&&!seen;i++){step(hit,{0:{...idle,fire:i<9,cursor:hit.heroes[1].p}});seen=hit.lab.ran.some(i=>hit.lab.program.ops[i].event==='hit')}
  assert.ok(seen,'the handler of a hit is named too')
  const battle=createBattle(compile(code))
  step(battle,{0:{...idle,fire:true}})
  assert.equal(battle.codes[0].ran,undefined)
})
