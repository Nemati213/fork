import test from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/lab-compiler.ts'
import {idle,HZ} from '../src/abilities.ts'
import {createBattle,labState,step} from '../src/world.ts'
import {actionCost,calm,CALM,PUSH_LIMIT} from '../src/lab.ts'
import {valid} from '../src/map.ts'

const well=(force=-170,energy=60)=>`let a
on.press("LMB", () => { a = projectile.create({speed: 80, energy: ${energy}}); a.stop() })
on.tick(p => p.push(200, ${force}))`
// Heroes stand on open ground of the arena center, everything else is away.
function arena(code,places){
  const w=createBattle(compile(code))
  w.crates=[];w.gems=[]
  for(const h of w.heroes){
    h.dead=h.id in places?0:1e6;h.shield=0
    if(h.id in places)h.p=h.prev={...places[h.id]}
  }
  return w
}
const fire={...idle,fire:true,cursor:{x:0,y:0}}

test('a pull moves a visible enemy, never its own hero, and pays for the way',()=>{
  const w=arena(well(),{0:{x:-145,y:40},1:{x:0,y:40}})
  step(w,{0:fire})
  const [s]=w.shots,start=w.heroes[1].p.x
  assert.equal(w.heroes[0].p.x,-145)
  for(let i=0;i<29;i++)step(w,{0:fire})
  const way=start-w.heroes[1].p.x+(0-start)
  assert.ok(Math.abs(way-30*170/HZ)<.01,String(way))
  // 60 at launch, 1 for the stop, then 1 for every 20 units.
  assert.equal(w.shots[0].power,60-1-Math.floor(way/20))
  assert.equal(s.owner,0)
  assert.equal(w.heroes[0].p.x,-145)
})

test('a push goes the other way, stops at a wall and ignores protected or hidden heroes',()=>{
  const w=arena(well(200),{0:{x:-145,y:40},1:{x:-40,y:40},2:{x:-145,y:120}})
  w.heroes[2].shield=1e6
  for(let i=0;i<HZ*2;i++){
    step(w,{0:fire})
    assert.ok(valid(w.heroes[1].p,23.98))
  }
  assert.ok(w.heroes[1].p.x>40)
  assert.deepEqual(w.heroes[2].p,{x:-145,y:120})
})

test('a hero at a wall costs the pusher nothing',()=>{
  const w=arena(well(200),{0:{x:200,y:0},1:{x:320.99,y:0}})
  if(!valid(w.heroes[1].p,23.98)||valid({x:322,y:0},23.98))return assert.fail('the wall has moved')
  for(let i=0;i<30;i++)step(w,{0:{...fire,aim:-Math.PI/2}})
  assert.equal(w.shots.find(s=>s.push)?.power,59)
  assert.ok(Math.abs(w.heroes[1].p.x-320.99)<.02)
})

test('a dash next to a pusher still meets everything on its way',()=>{
  const hit=push=>{
    const w=arena(well(200),{0:{x:280,y:-150},1:{x:280,y:-83}})
    const still=(p,power,more)=>({owner:0,p,aim:0,speed:0,radius:9,power,life:200,turn:0,bounces:0,split:false,blast:false,...more})
    if(push)w.shots.push(still({x:280,y:-150},50,{born:0,originKey:'LMB',handle:'a'}))
    w.shots.push(still({x:400,y:-115},99,{}))
    w.codes[1]=labState(compile('on.press("Space", () => { self.dash("aim", 240) })'))
    step(w,{1:{...idle,dash:true}})
    return w.heroes[1].hp
  }
  assert.equal(hit(false),1)
  assert.equal(hit(true),1)
})

test('many wells together stay slower than a walking hero, an empty well costs nothing',()=>{
  const names=['a','b','c','d','e']
  const w=arena(`let ${names}
on.press("LMB", () => { ${names.map(n=>`${n} = projectile.create({speed: 80, energy: 20}); ${n}.stop()`).join('; ')} })
on.tick(p => p.push(220, -200))`,{0:{x:-145,y:40},1:{x:0,y:40}})
  step(w,{0:fire})
  const before=w.heroes[1].p.x
  step(w,{0:fire})
  assert.ok(Math.abs(before-w.heroes[1].p.x-PUSH_LIMIT)<1e-9)
  // Walking away works against all five.
  step(w,{0:fire,1:{...idle,x:1}})
  step(w,{0:fire,1:{...idle,x:1}})
  assert.ok(w.heroes[1].p.x>before-PUSH_LIMIT)
  const empty=arena(well(),{0:{x:-145,y:40}})
  for(let i=0;i<60;i++)step(empty,{0:fire})
  assert.equal(empty.shots[0].power,59)
})

test('two wells of different heroes give the same result for any hero number',()=>{
  const run=(a,b,c)=>{
    const w=arena(well(),{[a]:{x:-145,y:40},[b]:{x:145,y:40},[c]:{x:20,y:60}})
    w.codes={[a]:labState(compile(well())),[b]:labState(compile(well(-90)))}
    for(let i=0;i<40;i++)step(w,{[a]:fire,[b]:{...fire,aim:Math.PI}})
    return [a,b,c].map(id=>w.heroes.find(h=>h.id===id).p).flatMap(p=>[p.x,p.y].map(v=>Math.round(v*1e6)))
  }
  assert.deepEqual(run(0,1,2),run(2,1,0))
  assert.deepEqual(run(0,1,2),run(1,2,0))
})

test('bounces are paid at launch, used one by one and refused without energy',()=>{
  const code=n=>`let b\non.press("LMB", () => { b = projectile.create({speed: 600, energy: 30, bounces: ${n}}) })`
  const life=n=>{
    const w=arena(code(n),{0:{x:-145,y:40}})
    step(w,{0:{...fire,aim:-Math.PI/2}})
    assert.equal(w.shots[0].power,30)
    assert.equal(w.heroes[0].energy,70-3*n)
    let i=0,turns=0,aim=w.shots[0].aim
    for(;w.shots.length&&i<HZ*5;i++){
      step(w,{})
      if(w.shots.length&&w.shots[0].aim!==aim){turns++;aim=w.shots[0].aim}
    }
    return {i,turns}
  }
  const [none,two]=[life(0),life(2)]
  assert.equal(none.turns,0)
  assert.equal(two.turns,2)
  assert.ok(two.i>none.i)
  assert.equal(actionCost(compile(code(5)),'LMB'),45)
  assert.throws(()=>compile(code(6)),/bounces/)
})

test('a fast object pulls weaker and pays only for the way it really made',()=>{
  const pulled=speed=>{
    const w=arena(well(-180,60),{0:{x:-145,y:40},1:{x:0,y:40}})
    step(w,{0:fire})
    const [s]=w.shots,{power}=s
    s.pushed=0
    let way=0
    for(let i=0;i<12;i++){
      // Hold it at one distance, only its speed differs.
      Object.assign(s,{p:{x:-145,y:40},aim:-Math.PI/2,speed:speed/HZ})
      w.shots=[s]
      const {x}=w.heroes[1].p
      step(w,{0:fire})
      way+=x-w.heroes[1].p.x
      Object.assign(s,{power:w.shots[0].power,pushed:w.shots[0].pushed})
    }
    return {way,cost:power-s.power}
  }
  assert.equal(calm(0),1)
  assert.ok(Math.abs(calm(CALM/HZ)-1)<1e-9)
  for(const speed of [0,CALM,500,900]){
    const {way,cost}=pulled(speed),share=Math.min(1,CALM/Math.max(1,speed))
    assert.ok(Math.abs(way-12*3*share)<1e-6,speed+' '+way)
    assert.equal(cost,Math.floor(way/20+1e-8))
  }
})
