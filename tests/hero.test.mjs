import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,SKILL_COOLDOWN,price,MAX_SHOTS} from '../src/abilities.ts'
import {createLab,step} from '../src/world.ts'
import {compile,LabError,samples,starter} from '../src/lab-compiler.ts'
import {dashPreview} from '../src/lab.ts'

const source=name=>samples.find(([label])=>label===name)[1]
const trap=source('Рывок и мина'),fan=source('Веер из рывка'),escape=source('Ракета и отскок')
const leap='self.dash("move", 160)'
const move=(direction='move')=>'on.press("Space", () => self.dash("'+direction+'", 160))'
const setup=code=>createLab(compile(code))
const frame=(w,input={})=>step(w,{0:{...idle,cursor:{x:220,y:40},...input}})
const dash={dash:true}

test('reordering statements changes the mine origin without changing the price',()=>{
  const swapped=trap.replace('  '+leap+'\n','').replace('  mine =','  '+leap+'\n  mine =')
  for(const [code,after] of [[trap,false],[swapped,true]]){
    const w=setup(code),me=w.heroes[0],start=me.p
    const preview=dashPreview(w.lab.program,start,idle)
    assert.equal(preview.cost,32)
    assert.equal(preview.total,67)
    frame(w,dash)
    assert.deepEqual(me.p,preview.end)
    assert.deepEqual(w.shots[0].p,after?me.p:start)
    assert.equal(w.shots[0].originKey,'Space')
    assert.equal(w.shots[0].speed,0)
    assert.equal(w.lab.spent,preview.total)
    assert.equal(me.energy,33)
  }
})

test('space acts before fire, shares energy and filters autonomous behavior by origin',()=>{
  const w=setup(trap)
  frame(w,{fire:true,dash:true})
  const [mine,shot]=w.shots
  assert.ok(mine.sensor)
  assert.equal(shot.sensor,undefined)
  assert.equal(shot.originKey,'LMB')
  assert.deepEqual(shot.prev,w.heroes[0].p)
  assert.equal(w.lab.spent,89)
  assert.equal(w.heroes[0].energy,11)
  const low=setup(trap)
  low.heroes[0].energy=70
  frame(low,{fire:true,dash:true})
  assert.equal(low.shots.length,1)
  assert.equal(low.shots[0].originKey,'Space')
  assert.match(low.lab.error,/22 энергии/)
  assert.equal(low.heroes[0].energy,3.25)
})

test('press, hold and release are independent for both inputs',()=>{
  const w=setup(escape)
  frame(w,{fire:true})
  const start=w.shots[0].p
  frame(w,{fire:true,dash:true})
  assert.equal(w.shots.length,1)
  assert.equal(w.shots[0].prev.x,start.x)
  assert.equal(w.heroes[0].p.x,-285)
  frame(w,dash)
  assert.equal(w.shots.length,8)
  assert.equal(w.heroes[0].dashCool,SKILL_COOLDOWN-1)
  const held=setup(starter.replaceAll('"LMB"', '"Space"'))
  frame(held,dash)
  frame(held,{dash:true,cursor:{x:0,y:300}})
  assert.ok(held.shots[0].aim>0)
  frame(held)
  assert.equal(held.shots.length,8)
})

test('the release volley starts after the dash and rejects a whole action during cooldown',()=>{
  const w=setup(fan),me=w.heroes[0]
  for(let i=0;i<4;i++)frame(w,dash)
  assert.equal(me.energy,100)
  assert.equal(w.shots.length,0)
  frame(w)
  assert.equal(w.shots.length,5)
  assert.ok(w.shots.every(s=>s.prev.x===me.p.x))
  assert.equal(w.lab.spent,69)
  const landing=me.p
  frame(w,dash)
  frame(w)
  assert.deepEqual(me.p,landing)
  assert.equal(w.shots.length,5)
  assert.equal(w.lab.spent,0)
  assert.match(w.lab.error,/Строка 4.*заряжается/)
})

test('focus loss cancels a held skill instead of firing its release action',()=>{
  const w=setup(fan)
  frame(w,dash)
  frame(w,{cancelHeld:true})
  assert.equal(w.shots.length,0)
  assert.equal(w.heroes[0].energy,100)
  frame(w,dash)
  frame(w)
  assert.equal(w.shots.length,5)
})

test('position, cooldown, effects and energy roll back when a later instruction fails',()=>{
  const w=setup(fan)
  w.heroes[0].energy=42
  frame(w,dash)
  frame(w)
  const me=w.heroes[0]
  assert.equal(me.energy,42.5)
  assert.equal(me.dashCool,0)
  assert.equal(me.p.x,-145)
  assert.deepEqual(w.effects,[])
  assert.match(w.lab.error,/Строка 5/)
  const full=setup(trap)
  frame(full,{fire:true})
  while(full.shots.length<MAX_SHOTS)full.shots.push({...full.shots[0],handle:undefined})
  frame(full,dash)
  assert.equal(full.heroes[0].p.x,-145)
  assert.equal(full.heroes[0].dashCool,0)
  assert.match(full.lab.error,/Лимит/)
})

test('dash uses WASD instead of walking twice, walls clip the preview and the actual cost',()=>{
  for(const [direction,x,y] of [['move',-145,200],['aim',15,40],['back',-305,40],['left',-145,-120],['right',-145,200]]){
    const w=setup(move(direction))
    frame(w,{dash:true,y:1})
    assert.ok(Math.abs(w.heroes[0].p.x-x)<.001)
    assert.ok(Math.abs(w.heroes[0].p.y-y)<.001)
  }
  const w=setup(move()),me=w.heroes[0]
  me.p={x:255,y:0}
  const preview=dashPreview(w.lab.program,me.p,idle)
  frame(w,dash)
  assert.deepEqual(me.p,preview.end)
  assert.ok(me.p.x<321&&me.p.x>320)
  assert.equal(100-me.energy,price(66))
  assert.equal(preview.cost,price(66))
  const stuck=setup(trap)
  stuck.heroes[0].p={x:320.99,y:0}
  frame(stuck,dash)
  assert.equal(stuck.shots.length,0)
  assert.equal(stuck.heroes[0].energy,100)
  assert.match(stuck.lab.error,/стена/)
})

test('only explicit press and release events can move the hero',()=>{
  for(const code of [move('warp'),move().replace('160','241'),move().replace('press','hold'),
    'on.tick(p => self.dash("aim", 100))', 'on.tick("Space", p => self.dash("aim", 100))',
    'on.press("Space", () => self.hp = 100)', 'let self\n'+move(),move().replace('Space','Q')])
    assert.throws(()=>compile(code),LabError)
  const w=setup(escape)
  Object.assign(w.lab.program.ops.find(op=>op.op==='dash'),{event:'tick',key:'LMB'})
  frame(w,{fire:true})
  assert.equal(w.heroes[0].p.x,-145)
  assert.match(w.lab.error,/Рывок доступен/)
})

test('mixed controls in Lab produce an identical armed replay',()=>{
  for(const code of [trap,fan,escape]){
    const a=createLab(compile(code),true),b=createLab(compile(code),true)
    for(let i=0;i<420;i++){
      const input={fire:i%100<40,dash:i%118<18,x:Math.cos(i/25),y:Math.sin(i/30),aim:i/35}
      b.heroes.reverse()
      frame(a,input);frame(b,input)
      assert.deepEqual(a,b)
    }
  }
})

test('a boomerang comes back to a hero who moved away and then circles nearby',()=>{
  const source=samples.find(([n])=>n==='Бумеранг')[1],w=createLab(compile(source))
  for(const h of w.heroes.slice(1))h.dead=1e6
  let far=0,near=Infinity
  for(let i=0;i<200&&(!i||w.shots.length);i++){
    step(w,{0:{...idle,fire:i<2,y:-1*Number(i>10&&i<70)}})
    const s=w.shots[0]
    if(!s)break
    const d=Math.hypot(s.p.x-w.heroes[0].p.x,s.p.y-w.heroes[0].p.y)
    far=Math.max(far,d)
    if(i>90)near=Math.min(near,d)
  }
  assert.ok(far>200,'far '+far)
  assert.ok(near<60,'near '+near)
  assert.throws(()=>compile(source.replace('self, 400','hero, 400')),/self/)
})
