import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,bots,ROUND,REGEN} from '../src/world.ts'
import {plan,kits,idle,price,MAX_EVENTS,MAX_SHOTS} from '../src/abilities.ts'
import {distance,valid,contact} from '../src/map.ts'

const base={energy:100,cool:0,dashCool:0,p:{x:0,y:0},held:false,active:0,pending:0}
const fire={...idle,fire:true}
const shot=(owner,x,y,aim=0)=>({owner,p:{x,y},life:40,aim,power:100})

test('simultaneous lethal damage permits a trade',()=>{
  const w=create(undefined,'round')
  w.shots=[shot(1,-165,66),shot(0,212,-88,Math.PI)]
  step(w,{})
  assert.deepEqual(w.heroes.map(h=>h.hp),[0,0,100,100])
  assert.deepEqual(w.heroes.map(h=>h.kills),[1,1,0,0])
})
test('continuous collision even when endpoints miss',()=>{
  assert.equal(contact({x:0,y:0},{x:100,y:0},{x:100,y:0},{x:0,y:0},10),.45)
  const w=create()
  w.shots=[shot(1,-60,66,Math.PI/2)]
  step(w,{0:{...idle,dash:true}})
  assert.equal(w.heroes[0].hp,0)
})
test('dash stops and pays for actual path, wall absorbs shot',()=>{
  const out=plan({...base,p:{x:250,y:0}},kits[0],{...idle,dash:true})
  assert.ok(out.p.x<321&&out.p.x>320)
  assert.equal(out.energy,100-price(71))
  const w=create()
  w.shots=[shot(0,334,0)]
  step(w,{})
  assert.equal(w.shots.length,0)
  assert.equal(w.effects[0].kind,'wall')
})
test('only one payment, locked aim and reserved capacity for delayed emissions',()=>{
  const w=create(kits[2])
  step(w,{0:fire})
  assert.equal(w.heroes[0].energy,64)
  assert.equal(w.queue.length,1)
  for(let i=0;i<12;i++)step(w,{0:{...idle,aim:2}})
  assert.equal(w.queue.length,0)
  assert.ok(Math.abs(w.heroes[0].energy-64-12*REGEN)<1e-6)
  assert.equal(w.shots.length,6)
  assert.equal(w.shots.reduce((a,b)=>a+b.power,0),36)
  assert.ok(w.shots.every(s=>Math.abs(s.aim)<.2))
  for(const limits of [{pending:MAX_EVENTS},{active:MAX_SHOTS-5},{energy:35}]){
    const s={...base,...limits}
    const out=plan(s,kits[2],fire)
    assert.equal(out.energy,s.energy)
    assert.equal(out.cool,0)
    assert.deepEqual(out.waves,[])
  }
})
test('invalid actions isolated and held dash is edge-triggered',()=>{
  const w=create()
  step(w,{0:{...fire,aim:NaN},1:fire})
  assert.equal(w.heroes[0].energy,100)
  assert.equal(w.shots.length,6)
  const bad=plan(base,{...kits[0],delays:[0,-1]},{...fire,dash:true})
  assert.deepEqual([bad.energy,bad.p,bad.waves],[100,base.p,[]])
  const o=plan({...base,held:true},kits[0],{...idle,dash:true})
  assert.equal(o.dashed,false)
  const move=plan({...base,energy:40},kits[0],{...fire,dash:true})
  assert.equal(move.dashed,true)
  assert.equal(move.waves.length,0)
  assert.equal(move.cool,0)
})
test('replays match, including reversed iteration, and round freezes',()=>{
  const a=create(undefined,'round'),b=create(undefined,'round'),c=create(undefined,'round')
  for(let i=0;i<ROUND;i++){
    const inputs={...bots(a),0:{...idle,aim:i/65,x:Math.sin(i/50),y:Math.cos(i/27),fire:true,dash:i%91===0}}
    b.heroes.reverse()
    step(a,inputs)
    step(b,{...bots(b),0:inputs[0]})
    step(c,structuredClone(inputs))
    for(const h of a.heroes){
      assert.ok(valid(h.p,23.99))
      assert.ok(h.energy>=0&&h.energy<=100)
      assert.ok(distance(h.p,h.prev)<241)
    }
    if(i%90===0){assert.deepEqual(a,b);assert.deepEqual(a,c)}
  }
  step(a,{})
  assert.deepEqual(a,b)
  assert.ok(a.heroes.some(h=>h.score>0))
  assert.ok(a.heroes.some(h=>h.kills>0))
})
