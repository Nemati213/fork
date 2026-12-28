import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,rivals,samples} from '../src/lab-compiler.ts'
import {alike,duel,LENGTH,share,Sparring} from '../src/sparring.ts'
import {bots,step} from '../src/world.ts'

const pool=rivals(),program=name=>compile(samples.find(([n])=>n===name)[1])
function check(name,starts=6){
  const s=new Sparring(program(name),pool,starts)
  while(!s.finished)s.next()
  return s
}

test('a program is even with itself and every rival is met equally often from both sides',()=>{
  for(const name of ['Самонаведение','Мина','Узкий веер']){
    const s=check(name),own=s.rows.find(r=>r.name===name)
    assert.equal(share(own).wins,50,name)
    assert.equal(own.dealt,own.taken)
    assert.ok(s.rows.every(r=>r.met===12&&r.points>=0&&r.points<=12))
    assert.equal(s.sum.met,s.total)
  }
})

test('the same check gives the same numbers, and a stronger program gets more',()=>{
  assert.deepEqual(check('Воронка').rows,check('Воронка').rows)
  assert.ok(share(check('Воронка').sum).wins>share(check('Мина').sum).wins+15)
  // The pilot really plays the program. Without a name the hero would stand unarmed.
  for(const name of ['Управляемая ракета','Дробовик','Насквозь'])assert.ok(check(name,2).sum.dealt>0,name)
})

test('a check can stop at any duel and changes neither the program nor the rivals',()=>{
  const before=JSON.stringify(pool),s=new Sparring(program('Мина'),pool,4),own=JSON.stringify(s.program)
  assert.deepEqual(share(s.sum),{wins:0,dealt:0,taken:0})
  for(let i=0;i<11;i++)s.next()
  assert.deepEqual(s.rows.map(r=>r.met),[2,2,2,1,1,1,1,1])
  while(!s.finished)s.next()
  const rows=structuredClone(s.rows)
  s.next()
  assert.deepEqual(s.rows,rows)
  assert.deepEqual([JSON.stringify(pool),JSON.stringify(s.program)],[before,own])
  const {points}=duel(pool[0],pool[1],3)
  assert.ok([0,.5,1].includes(points))
})

test('a lost duel is shown again exactly as it was counted',()=>{
  const s=check('Мина'),lost=s.rows.findIndex(r=>r.name==='Снайпер')
  assert.ok(s.rows[lost].lost!==undefined)
  for(const j of s.rows.keys()){
    const w=s.again(j),[me,rival]=w.heroes
    // The page asks for the lines that worked, which must not change the fight.
    w.codes[0].ran=[]
    for(let t=0;t<LENGTH&&!me.dead&&!rival.dead;t++)step(w,bots(w,true))
    const {points,dealt,taken}=duel(s.me,pool[j],s.rows[j].lost??0)
    assert.deepEqual([100-rival.hp,100-me.hp],[dealt,taken])
    if(s.rows[j].lost!==undefined)assert.equal(points,0,s.rows[j].name)
  }
})

test('the pilot rams with a rocket that would scatter around the target',()=>{
  const {wins,dealt}=share(check('Управляемая ракета').sum)
  assert.ok(wins>15&&dealt>45,wins+' '+dealt)
})

test('comments do not make another program, a number does',()=>{
  const [,source]=samples.find(([n])=>n==='Мина')
  assert.ok(alike(compile(source),compile('// note\n\n'+source)))
  assert.ok(!alike(compile(source),compile(source.replace('45','44'))))
})
