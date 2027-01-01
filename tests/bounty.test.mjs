import test from 'node:test'
import assert from 'node:assert/strict'
import {bounty,KILL_VALUE,REVENGE,WANTED} from '../src/arena.ts'
import {create,step} from '../src/world.ts'
import {idle,kits} from '../src/abilities.ts'
import {Room} from '../src/room.ts'
import {kit,network,quiet} from './network.mjs'

// Heroes stand apart, each of fights is one round of full power next to its target.
function arena(n=4){
  const w=create(kits[0],'free',13)
  w.heroes=w.heroes.slice(0,n)
  w.crates=[];w.gems=[]
  for(const h of w.heroes)Object.assign(h,{p:{x:-1800+h.id*200,y:-1380},prev:{x:-1800+h.id*200,y:-1380},shield:0})
  return w
}
const back=h=>{Object.assign(h,{hp:100,dead:0,shield:0});h.prev=h.p}
function fight(w,...pairs){
  w.shots=pairs.map(([owner,victim])=>({owner,p:{...w.heroes[victim].p},aim:0,speed:0,power:100,life:9,radius:5,turn:0,bounces:0,split:false,blast:false}))
  step(w,{})
  const bursts=w.effects.filter(e=>e.kind==='burst')
  for(const [,victim] of pairs)back(w.heroes[victim])
  return bursts
}

test('a price grows from the third victory and stops at twice the value of a fight',()=>{
  assert.deepEqual([0,1,2,3,4,5,6,7,50].map(bounty),[0,0,0,50,100,150,200,200,200])
  assert.equal(bounty(undefined),0)
  const w=arena(),[a,b]=w.heroes
  for(let i=0;i<WANTED;i++)assert.equal(fight(w,[0,2])[0].points,KILL_VALUE)
  assert.equal(a.streak,WANTED)
  assert.equal(a.score,3*KILL_VALUE)
  const [e]=fight(w,[1,0])
  assert.deepEqual([e.points,e.revenge],[KILL_VALUE+50,undefined])
  assert.equal(b.score,KILL_VALUE+50)
  // The price is gone together with the life.
  assert.equal(a.streak,undefined)
  assert.equal(fight(w,[3,0])[0].points,KILL_VALUE)
})

test('a grudge is settled once and only with the last winner',()=>{
  const w=arena(),[a]=w.heroes
  fight(w,[1,0]);fight(w,[2,0])
  assert.equal(a.grudge,2)
  assert.equal(fight(w,[0,1])[0].points,KILL_VALUE)
  const [e]=fight(w,[0,2])
  assert.deepEqual([e.points,e.revenge],[KILL_VALUE+REVENGE,true])
  assert.equal(a.grudge,undefined)
  assert.equal(fight(w,[0,2])[0].points,KILL_VALUE)
})

test('two heroes who end each other are paid by what was true before',()=>{
  for(const order of [[[0,1],[1,0]],[[1,0],[0,1]]]){
    const w=arena(),[a,b]=w.heroes
    for(let i=0;i<3;i++)fight(w,[0,2])
    fight(w,[0,1])
    // Hero 0 has four victories, hero 1 has a score to settle with him.
    const bursts=fight(w,...order)
    assert.deepEqual(bursts.map(e=>[e.source,e.points]).sort(),[[0,KILL_VALUE],[1,KILL_VALUE+100+REVENGE]])
    assert.deepEqual([a.streak,b.streak,a.grudge,b.grudge],[undefined,undefined,1,0])
  }
})

test('the short round and a plain step know nothing about prices',()=>{
  const w=create(kits[0],'round')
  w.shots=[{owner:0,p:{...w.heroes[1].p},aim:0,speed:0,power:100,life:9,radius:5,turn:0,bounces:0,split:false,blast:false}]
  step(w,{0:idle})
  const e=w.effects.find(e=>e.kind==='burst')
  assert.ok(e&&!('points' in e)&&!('streak' in w.heroes[0]))
})

test('a price reaches other players, a newcomer starts without one',()=>{
  const net=network([{loadout:{kit},play:()=>idle},{loadout:{kit},play:()=>idle}])
  quiet(net.room)
  net.run(1,20)
  const [a,b]=net.links,hero=id=>net.room.hero(id)
  Object.assign(hero(a.seat.id),{streak:5,slow:[30,900]})
  hero(b.seat.id).grudge=a.seat.id
  net.run(20,40)
  const world=b.remote.view(40*1000/60),seen=world.heroes[b.remote.swap(a.seat.id)]
  assert.equal(seen.streak,5)
  assert.equal(seen.slow[0],30)
  // Who beat this player stays his own business, in his own numbers.
  assert.equal(world.heroes[0].grudge,b.remote.swap(a.seat.id))
  assert.ok(world.heroes.every(h=>!h.id||h.grudge===undefined))
  assert.equal(world.heroes[0].streak,undefined)
  const room=new Room(),old=room.world.heroes[0]
  Object.assign(old,{streak:9,grudge:3});room.world.heroes[5].grudge=0
  const seat=room.join('Новый',{kit},'t')
  assert.equal(seat.id,0)
  assert.deepEqual([old.streak,old.grudge,room.world.heroes[5].grudge],[undefined,undefined,undefined])
})
