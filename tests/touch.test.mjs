import test from 'node:test'
import assert from 'node:assert/strict'
import {Controls} from '../src/controls.ts'
import {ring} from '../src/touch.ts'
import {idle,kits} from '../src/abilities.ts'
import {compile,samples,starter} from '../src/lab-compiler.ts'
import {create,createLab,step} from '../src/world.ts'
import {readInput} from '../src/room.ts'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)
const left=c=>c.stick(1,{x:90,y:200},375,325,0)
const right=c=>c.stick(2,{x:270,y:200},375,325,0)
const both=()=>{
  const c=new Controls()
  left(c);right(c)
  c.move(1,{x:280,y:200})
  c.move(2,{x:270,y:100})
  return c
}

test('radial dead zone, proportional speed and diagonal saturation on a small field',()=>{
  const c=new Controls()
  left(c)
  const r=c.touch.left.radius
  c.move(1,{x:93,y:202})
  assert.deepEqual(c.sample(0,0,false),idle)
  c.move(1,{x:90+r*.56,y:200})
  near(c.direction().x,.5)
  const w=create(kits[0],'range'),me=w.heroes[0],x=me.p.x
  step(w,{0:c.sample(0,0,false)})
  near(me.p.x-x,4.7/2)
  c.move(1,{x:-210,y:600})
  assert.deepEqual(c.direction(),{x:-.6,y:.8})
})

test('two fingers keep their sides across the center and lift independently in either order',()=>{
  for(const first of [1,2]){
    const c=both()
    assert.equal(c.stick(9,{x:290,y:110},375,325,2),undefined)
    c.up(9)
    assert.deepEqual(c.sample(2,0,false),{...idle,x:1,fire:true,aim:-Math.PI/2})
    c.up(first)
    c.move(first,{x:10,y:10})
    assert.deepEqual(c.sample(2,0,false),{...idle,x:first===1?0:1,fire:first===1,aim:-Math.PI/2})
    c.up(3-first)
    assert.deepEqual(c.sample(2,0,false),{...idle,aim:-Math.PI/2})
  }
})

test('cursor follows the hero at variable range and survives lift and network validation',()=>{
  const c=new Controls()
  right(c)
  const hero={x:-147,y:45}
  const next=()=>c.sample(2,0,false,hero,{x:999,y:999})
  assert.deepEqual(next().cursor,hero)
  c.move(2,{x:270+c.touch.right.radius*.56,y:200})
  near(next().cursor.x,hero.x+160)
  c.move(2,{x:30,y:200})
  c.up(2)
  hero.x+=10
  const input=next()
  assert.equal(input.fire,false)
  near(input.cursor.x,hero.x-320)
  near(input.cursor.y,hero.y)
  const sent={...input,seq:1}
  assert.deepEqual(readInput(JSON.parse(JSON.stringify(sent))),sent)
})

test('Lab starter presses once, steers on hold and splits exactly once on release',()=>{
  const w=createLab(compile(starter)),c=new Controls()
  const tick=()=>step(w,{0:c.sample(2,0,false,w.heroes[0].p)})
  right(c)
  c.move(2,{x:340,y:200})
  tick()
  assert.equal(w.shots.length,1)
  near(w.shots[0].aim,0)
  c.move(2,{x:270,y:300})
  tick()
  near(w.shots[0].aim,Math.PI/60)
  c.up(2)
  tick()
  assert.equal(w.shots.length,8)
  assert.ok(w.effects.some(e=>e.kind==='split'))
  tick()
  assert.ok(!w.effects.some(e=>e.kind==='split'))
})

test('the first shot flies where the thumb points, a tap repeats the direction, a still thumb fires after 150 ms',()=>{
  const sniper=samples.find(([n])=>n==='Снайпер')[1]
  const w=createLab(compile(sniper)),c=new Controls(),tick=()=>step(w,{0:c.sample(0,0,false,w.heroes[0].p)})
  right(c)
  // The thumb needs a few steps to show the direction, and nothing flies the old way.
  for(const y of [198,194,190]){c.move(2,{x:270,y});tick()}
  assert.equal(w.shots.length,0)
  c.move(2,{x:270,y:150});tick()
  assert.equal(w.shots.length,1)
  near(w.shots[0].aim,-Math.PI/2)
  c.up(2);tick()
  w.heroes[0].energy=100
  right(c);c.up(2)
  const tap=c.sample(0,0,false)
  assert.ok(tap.fire)
  near(tap.aim,-Math.PI/2)
  assert.equal(c.sample(0,0,false).fire,false)
  right(c)
  const waits=Array.from({length:12},()=>c.sample(0,0,false).fire)
  assert.deepEqual(waits,waits.map((_,i)=>i>=9))
  // A menu that opens over a waiting thumb must not leave a shot behind.
  c.clear();right(c);c.clear();c.up(2)
  assert.equal(c.sample(0,0,false).fire,false)
})

test('fire passes from the button to the stick without a second shot',()=>{
  const w=createLab(compile(starter)),c=new Controls(),tick=()=>step(w,{0:c.sample(0,0,false,w.heroes[0].p)})
  c.button(3,'ShootButton');tick()
  right(c);tick()
  c.up(3);tick()
  c.move(2,{x:340,y:200});tick()
  assert.equal(w.shots.length,1)
  assert.equal(w.lab.used,40)
  c.up(2);tick()
  assert.equal(w.shots.length,8)
  assert.equal(w.lab.used,40)
})

test('a release and a new press between two steps are both seen, by touch and by mouse',()=>{
  const act={
    touch:c=>{right(c);c.move(2,{x:340,y:200})},
    mouse:c=>c.button(2,'Mouse0'),
    key:c=>c.press('KeyF')
  }
  for(const [name,down] of Object.entries(act))for(const short of [false,true]){
    const c=new Controls(),up=()=>name==='key'?c.release('KeyF'):c.up(2),fire=()=>c.sample(0,0,false).fire
    down(c)
    assert.deepEqual([fire(),fire()],[true,true],name)
    up();down(c)
    if(short)up()
    assert.deepEqual([fire(),fire(),fire()],[false,true,!short],name)
  }
  // Two quick taps before the first step stay one, nothing was held yet.
  const c=new Controls()
  for(let i=0;i<2;i++){c.press('KeyF');c.release('KeyF')}
  assert.deepEqual([1,2,3].map(()=>c.sample(0,0,false).fire),[true,false,false])
})

test('third finger holds the skill while moving and firing, short button taps survive a tick',()=>{
  const c=both()
  c.button(3,'DashButton')
  const sample=()=>c.sample(0,0,false)
  for(let i=0;i<3;i++)assert.deepEqual(sample(),{...idle,x:1,fire:true,dash:true,aim:-Math.PI/2})
  c.up(2)
  assert.deepEqual(sample(),{...idle,x:1,dash:true,aim:-Math.PI/2})
  c.up(3)
  assert.equal(sample().dash,false)
  c.button(4,'ShootButton');c.up(4)
  c.button(5,'DashButton');c.up(5)
  assert.deepEqual(sample(),{...idle,x:1,fire:true,dash:true,aim:-Math.PI/2})
  assert.deepEqual(sample(),{...idle,x:1,aim:-Math.PI/2})

  const w=createLab(compile(starter.replaceAll('LMB','Space')))
  const tick=()=>step(w,{0:c.sample(0,0,false,w.heroes[0].p)})
  c.button(6,'DashButton')
  tick()
  assert.equal(w.shots.length,1)
  tick()
  assert.ok(w.lab.spaceDown)
  c.up(6)
  tick()
  assert.equal(w.shots.length,8)
})

test('cancellation clears both sticks, buttons and taps without a Lab release',()=>{
  const w=createLab(compile(starter)),c=both()
  c.button(3,'DashButton')
  step(w,{0:c.sample(0,0,false,w.heroes[0].p)})
  assert.ok(w.lab.down&&w.lab.spaceDown)
  c.button(4,'ShootButton')
  c.clear()
  for(const id of [1,2,3,4])c.up(id)
  const input=c.sample(0,0,false)
  assert.deepEqual(input,{...idle,cancelHeld:true})
  assert.ok(!c.touch.left&&!c.touch.right)
  step(w,{0:input})
  assert.ok(!w.lab.down&&!w.lab.spaceDown)
  assert.equal(w.shots.length,1)
  assert.deepEqual(c.sample(0,0,false),idle)
})

test('a short touch uses the 150 ms buffer once and cancellation drops it',()=>{
  for(const cool of [10,11]){
    const c=both()
    c.up(2)
    assert.ok(c.sample(0,cool,false).fire)
    c.mouse()
    assert.equal(c.sample(1,2,false).fire,false)
    const input=c.sample(1,1,false)
    assert.equal(input.fire,cool===10)
    assert.equal(input.aim,cool===10?-Math.PI/2:1)
    assert.equal(c.sample(1,0,false).fire,false)
  }
  const c=both()
  c.sample(0,5,false)
  c.clear()
  assert.equal(c.sample(0,1,false).fire,false)
})

test('touch and mouse releases do not steal each other or the keyboard',()=>{
  const c=new Controls()
  c.button(7,'Mouse0')
  left(c);c.up(1)
  assert.ok(c.sample(1,0,false).fire)
  right(c);c.up(2)
  c.mouse()
  assert.deepEqual(c.sample(1,0,false),{...idle,aim:1,fire:true})
  assert.ok(c.sample(1,0,false).fire)
  right(c)
  c.up(7)
  c.press('KeyW')
  c.move(2,{x:345,y:200})
  assert.deepEqual(c.sample(1,0,false),{...idle,fire:true,y:-1})
  c.up(2);c.mouse()
  const cursor={x:11,y:22}
  assert.deepEqual(c.sample(1,0,false,{x:0,y:0},cursor),{...idle,y:-1,aim:1,cursor})
})

test('rings fit each half between the top controls and skill buttons in both phone orientations',()=>{
  for(const [w,h,lab] of [[375,812,false],[812,375,false],[375,325,true],[430,327,true]]){
    for(const x of [0,w/2-1,w/2,w-1])for(const y of [0,h/2,h-1]){
      const c=new Controls(),left=x<w/2
      const side=c.stick(1,{x,y},w,h,0)
      const p=ring(c.touch[side],left,w,h,lab)
      const edge=p.r*1.2+1
      assert.ok(p.x-edge>=(left?0:w/2)&&p.x+edge<=(left?w/2:w))
      assert.ok(p.y-edge>=(lab?80:100)&&p.y+edge<=h-(lab?60:105))
    }
  }
})

test('shoot button and stick share fire until the last pointer lifts',()=>{
  for(const first of [2,3]){
    const c=new Controls()
    right(c);c.move(2,{x:340,y:200});c.button(3,'ShootButton')
    assert.ok(c.sample(0,0,false).fire)
    c.up(first)
    assert.ok(c.sample(0,0,false).fire)
    c.up(5-first)
    assert.equal(c.sample(0,0,false).fire,false)
  }
})
