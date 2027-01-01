import test from 'node:test'
import assert from 'node:assert/strict'
import {nextRule,rules} from '../src/rules.ts'
import {bots,create,REGEN,ROUND,step} from '../src/world.ts'
import {idle,kits,SKILL_COOLDOWN} from '../src/abilities.ts'

const round=(rule,n=2)=>{
  const w={...create(kits[0],'round'),...(rule&&{rule})}
  w.heroes.length=n
  w.gems=[]
  for(const h of w.heroes)Object.assign(h,{p:{x:-60+h.id*200,y:40},prev:{x:-60+h.id*200,y:40},shield:0,aim:0})
  return w
}
const hit=(w,owner,victim,power)=>({owner,p:{...w.heroes[victim].p},aim:0,speed:0,power,life:9,radius:5,turn:0,bounces:0,split:false,blast:false})
const strike=(rule,...blows)=>{
  const w=round(rule)
  w.heroes[0].hp=40
  w.shots=blows.map(([owner,victim,power])=>hit(w,owner,victim,power))
  step(w,{})
  return w
}

test('every law changes one thing and leaves the others alone',()=>{
  const plain=strike(undefined,[0,1,30]),[a,b]=plain.heroes
  assert.deepEqual([a.hp,b.hp],[40,70])
  for(const rule of Object.keys(rules)){
    const [me,foe]=strike(rule,[0,1,30]).heroes
    assert.deepEqual([me.hp,foe.hp],[rule==='thirst'?55:40,rule==='glass'?40:70],rule)
  }
  const spent=rule=>{const w=round(rule);w.heroes[0].energy=10;step(w,{});return w.heroes[0].energy}
  for(const rule of Object.keys(rules))assert.equal(spent(rule),10+(rule==='flow'?2:1)*REGEN,rule)
  const dashed=rule=>{const w=round(rule);step(w,{0:{...idle,dash:true}});return w.heroes[0].dashCool}
  for(const rule of Object.keys(rules))assert.equal(dashed(rule),rule==='wind'?Math.ceil(SKILL_COOLDOWN/2):SKILL_COOLDOWN,rule)
  const fired=rule=>{const w=round(rule);step(w,{0:{...idle,fire:true}});return w.shots.map(s=>s.bounces)}
  for(const rule of Object.keys(rules))assert.ok(fired(rule).every(n=>n===(rule==='rubber'?2:0)),rule)
})

test('thirst heals after all blows of a step, never above full health and never the dead',()=>{
  const both=strike('thirst',[0,1,100],[1,0,60])
  assert.deepEqual(both.heroes.map(h=>[h.hp,!!h.dead]),[[0,true],[0,true]])
  const full=round('thirst')
  full.heroes[0].hp=95
  full.shots=[hit(full,0,1,40)]
  step(full,{})
  assert.equal(full.heroes[0].hp,100)
  assert.equal(full.effects.find(e=>e.kind==='repair').amount,5)
})

test('the order of heroes and rounds does not change a round with a law',()=>{
  const play=(rule,turned)=>{
    const w={...create(kits[0],'round'),rule},log=[]
    for(let t=0;t<1500;t++){
      if(turned){w.heroes.reverse();w.shots=[...w.shots]}
      step(w,bots(w,true))
      if(t%50===0)log.push(w.heroes.map(h=>[h.p,h.hp,h.energy,h.score,h.kills]))
    }
    return log
  }
  for(const rule of Object.keys(rules))assert.deepEqual(play(rule,true),play(rule,false),rule)
})

test('a law comes at random but never twice in a row',()=>{
  const names=Object.keys(rules),seen=new Set()
  let last
  for(let i=0;i<200;i++){
    const next=nextRule(last)
    assert.notEqual(next,last)
    seen.add(last=next)
  }
  assert.equal(seen.size,names.length)
  for(const edge of [0,.999999])assert.ok(names.includes(nextRule('glass',()=>edge)))
  for(const {name,about} of Object.values(rules))assert.ok(name.length<=16&&about.length<=60)
})
