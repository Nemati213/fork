import test from 'node:test'
import assert from 'node:assert/strict'
import {easeOf,improved,reached,readLadder,rungs} from '../src/ladder.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {bots,createDuel,ended,ROUND,step} from '../src/world.ts'
import {idle} from '../src/abilities.ts'

const code=({name,source})=>source??samples.find(([n])=>n===name)?.[1]
const program=name=>compile(samples.find(([n])=>n===name)[1])
const rival=i=>({name:rungs[i].name,program:compile(code(rungs[i]))})
// Both heroes are led by the pilot of the bots.
function play(mine,i,ease=easeOf(i)){
  const w=createDuel(mine,rival(i),ease)
  w.rivals[0]='Вы'
  while(!ended(w))step(w,bots(w,true))
  return w
}

test('every rung has a program, a hint and a name of its own, and can be beaten',()=>{
  assert.equal(new Set(rungs.map(r=>r.name)).size,rungs.length)
  const tools=['Самонаведение','Снайпер','Воронка','Зеркальный щит','Узкий веер'].map(program)
  for(const [i,r] of rungs.entries()){
    assert.ok(code(r),r.name)
    assert.ok(r.about.length>10&&r.about.length<80,r.name)
    assert.ok(tools.some(mine=>{const [a,b]=play(mine,i).heroes;return a.kills>b.kills}),r.name)
  }
  // Only the boss is not among the samples, so its name must not hide one.
  assert.ok(rungs.every(r=>!r.source||!samples.some(([n])=>n===r.name)))
})

test('the rivals get quicker on the way up',()=>{
  const eases=rungs.map((_,i)=>easeOf(i))
  assert.equal(eases[0],1)
  assert.equal(eases.at(-1),.5)
  assert.ok(eases.every((e,i)=>!i||e<eases[i-1]))
  // Fewer shots at the same player in the same time.
  const shots=ease=>{
    const w=createDuel(program('Дробовик'),rival(0),ease)
    let n=0
    for(let t=0;t<1200;t++){
      w.heroes[0].hp=100
      step(w,bots(w))
      n+=w.effects.filter(e=>e.kind==='shot'&&e.id===1).length
    }
    return n
  }
  assert.ok(shots(1)<shots(0),shots(1)+' '+shots(0))
})

test('a duel has no zone, no points and no crystals, and stops at the second victory',()=>{
  const w=play(program('Снайпер'),0)
  const [me,foe]=w.heroes
  assert.equal(Math.max(me.kills,foe.kills),2)
  assert.deepEqual([me.score,foe.score,me.zoneTicks,w.gems.length,w.control],[0,0,0,0,-1])
  const before=JSON.stringify(w)
  step(w,{0:{...idle,fire:true}})
  assert.equal(JSON.stringify(w),before)
  // The same duel always ends the same way.
  assert.equal(JSON.stringify(play(program('Снайпер'),0).heroes),JSON.stringify(w.heroes))
})

test('both start protected, time runs out without a winner',()=>{
  const w=createDuel(program('Мина'),rival(3),1)
  assert.deepEqual(w.heroes.map(h=>h.shield),[90,90])
  for(let t=0;t<ROUND+10;t++)step(w,{})
  assert.equal(w.tick,ROUND)
  assert.deepEqual(w.heroes.map(h=>h.kills),[0,0])
  assert.ok(ended(w))
})

test('the next rung opens after a victory, damaged results are only lost',()=>{
  assert.equal(reached({}),0)
  const best={[rungs[0].name]:{ops:2,time:900},[rungs[1].name]:{ops:3,time:500}}
  assert.equal(reached(best),2)
  // A hole in the list, left by another order of rivals, stays to be climbed.
  assert.equal(reached({[rungs[1].name]:{ops:3,time:500}}),0)
  assert.equal(reached(Object.fromEntries(rungs.map(r=>[r.name,{ops:1,time:1}]))),rungs.length-1)
  assert.deepEqual(readLadder(JSON.stringify({...best,Чужой:{ops:1,time:1}})),best)
  for(const raw of [null,'','{','null','[]','5',JSON.stringify({[rungs[0].name]:{ops:0,time:5}}),JSON.stringify({[rungs[0].name]:{ops:'2',time:5}})])assert.deepEqual(readLadder(raw),{},String(raw))
  assert.deepEqual(improved({ops:5,time:100},{ops:3,time:400}),{ops:3,time:100})
  assert.deepEqual(improved(undefined,{ops:3,time:400}),{ops:3,time:400})
})
