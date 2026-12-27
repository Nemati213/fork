import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,starter,rivals} from '../src/lab-compiler.ts'
import {actionCost,MAX_FIELDS} from '../src/lab.ts'
import {bots,create,createBattle,changeProgram,labState,step} from '../src/world.ts'
import {HZ,MAX_SHOTS,slots} from '../src/abilities.ts'

const rocket=compile(starter),samples=rivals()

test('without local rivals the original arena and bot inputs are unchanged',()=>{
  const old={...create(),codes:{0:labState(rocket)}},w=createBattle(rocket)
  assert.deepEqual(w,old)
  assert.deepEqual(createBattle(rocket,[]),old)
  // A disconnected network seat can have a program too.
  for(let t=0;t<3*HZ;t++){
    const input=bots(w)
    const room={...w,codes:{2:labState(rocket)}}
    assert.deepEqual(bots(room,true)[2],input[2])
    assert.deepEqual(bots({...w,codes:undefined}),input)
    step(w,input)
    step(old,bots(old))
  }
  assert.deepEqual(w,old)
})

test('rivals wait for energy and leave the nearest opponent to attack a beginner',()=>{
  const w=createBattle(rocket,samples),[me,other]=w.heroes
  const bot=w.heroes.find(h=>w.rivals[h.id]==='Самонаведение')
  for(const h of w.heroes)if(h!==me&&h!==bot)h.dead=1
  me.p={x:125,y:40}
  bot.p={x:-125,y:40}
  w.crates=[]
  function attacks(){
    const errors=[]
    for(w.tick=0;w.tick<10*HZ;w.tick++){
      const input=bots(w)[bot.id]
      if(!input.fire)continue
      assert.deepEqual(input.cursor,me.p)
      errors.push(Math.abs(input.aim))
    }
    return errors
  }
  const learning=attacks()
  me.kills=3
  const experienced=attacks()
  assert.ok(learning.length>0&&learning.length<experienced.length)
  assert.ok(Math.max(...learning)>Math.max(...experienced))
  bot.energy=actionCost(w.codes[bot.id].program,'LMB')-1
  assert.deepEqual(attacks(),[])
  bot.energy=100
  other.dead=0
  other.shield=1
  other.p={x:125,y:140}
  assert.deepEqual(attacks(),[])
})

test('all five rivals fire, hit and replay within their own budgets',()=>{
  const w=createBattle(rocket,samples),copy=createBattle(rocket,rivals())
  const ids=Object.keys(w.rivals).map(Number)
  assert.equal(new Set(Object.values(w.rivals)).size,5)
  assert.equal(w.heroes.filter(h=>!w.codes[h.id]).length,7)
  assert.ok(ids.some(id=>id<=3||id===12)&&ids.some(id=>id>=4&&id<=11))
  const fired=new Set(),hit=new Set(),space=new Set(),held=new Set(),split=new Set()
  for(let t=0;t<30*HZ;t++){
    const input=bots(w)
    for(const id of ids){
      const {fire,dash,cursor}=input[id]??{}
      const {down,program}=w.codes[id]
      if(fire||dash)assert.ok(cursor)
      if(fire&&down)held.add(id)
      if(dash)space.add(id)
      if(fire&&!down||dash)assert.ok(w.heroes[id].energy>=actionCost(program,dash?'Space':'LMB'))
    }
    step(w,input)
    if(t%7===0)copy.heroes.reverse()
    step(copy,bots(copy))
    for(const e of w.effects){
      if(e.kind==='shot')fired.add(e.id)
      if(e.kind==='split')split.add(e.id)
      if(e.kind==='hit')for(const [id] of e.parts)hit.add(id)
    }
    for(const id of ids){
      const shots=w.shots.filter(s=>s.owner===id)
      assert.ok(shots.reduce((n,s)=>n+slots(s),0)<=MAX_SHOTS)
      assert.ok(shots.filter(s=>s.field).length<=MAX_FIELDS)
      assert.ok(w.heroes[id].energy>=0&&w.heroes[id].energy<=100)
      assert.equal(w.codes[id].error,'')
    }
    if(t%HZ===0)assert.deepEqual(w,copy)
  }
  for(const id of ids){
    assert.ok(fired.has(id)&&hit.has(id),w.rivals[id])
    const {ops}=w.codes[id].program
    if(ops.some(op=>op.key==='Space'))assert.ok(space.has(id))
    if(ops.some(op=>op.event==='hold'))assert.ok(held.has(id)&&split.has(id))
  }
  assert.deepEqual(w,copy)
})

test('changing the player program leaves opponents, their controls and shots intact',()=>{
  const w=createBattle(rocket,samples)
  for(let t=0;t<40;t++)step(w,{...bots(w),0:{x:0,y:0,aim:0,fire:true,dash:false,cursor:{x:300,y:0}}})
  assert.ok(w.shots.some(s=>!s.owner)&&w.shots.some(s=>s.owner))
  const expected=structuredClone(w)
  expected.codes[0].program=samples[0].program
  expected.codes[0].notice=''
  expected.shots=expected.shots.filter(s=>s.owner)
  changeProgram(w,samples[0].program)
  assert.deepEqual(w,expected)
  for(let t=0;t<HZ;t++)step(w,bots(w))
  assert.deepEqual(w.rivals,expected.rivals)
})
