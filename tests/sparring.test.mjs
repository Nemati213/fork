import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,rivals,samples} from '../src/lab-compiler.ts'
import {alike,arrange,duel,LENGTH,mirror,share,Sparring} from '../src/sparring.ts'
import {bots,step} from '../src/world.ts'

const pool=rivals(),program=name=>compile(samples.find(([n])=>n===name)[1])
function check(name,starts=6){
  const s=new Sparring(program(name),pool,starts)
  while(!s.finished)s.next()
  return s
}

test('a program is even with itself and every rival is met equally often from both sides',()=>{
  for(const name of ['Самонаведение','Мина','Узкий веер']){
    const s=new Sparring(program(name),pool.filter(r=>r.name===name),6)
    while(!s.finished)s.next()
    const [own]=s.rows
    assert.equal(share(own).wins,50,name)
    assert.equal(own.dealt,own.taken)
  }
  const s=check('Мина')
  assert.ok(s.rows.every(r=>r.met===12&&r.points>=0&&r.points<=12))
  assert.equal(s.sum.met,s.total)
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
    const {world:w,right}=s.again(j)
    // The page asks for the lines that worked, which must not change the fight.
    w.codes[Number(right)].ran=[]
    for(let t=0;t<LENGTH&&!w.heroes.some(h=>h.dead);t++)step(w,bots(w,true))
    const {start}=s.rows[j].lost??{start:0},end=right?duel(pool[j],s.me,start):duel(s.me,pool[j],start)
    assert.deepEqual(w.heroes.map(h=>100-h.hp),[end.taken,end.dealt])
    if(s.rows[j].lost)assert.equal(end.points,Number(right),s.rows[j].name)
  }
})

test('a program that loses only from the right side still shows a lost duel, with the player as hero 0',()=>{
  const s=new Sparring(program('Зеркальный щит'),pool.filter(r=>r.name==='Узкий веер'))
  while(!s.finished)s.next()
  const [row]=s.rows
  assert.ok(row.points<row.met&&row.lost?.right)
  const {world:w}=s.again(0)
  let shots=0
  for(let t=0;t<LENGTH&&!w.heroes.some(h=>h.dead);t++){
    step(w,bots(w,true))
    const view=mirror(w)
    assert.deepEqual(view.heroes.map(h=>[h.id,h.hp]),[[0,w.heroes[1].hp],[1,w.heroes[0].hp]])
    assert.equal(view.codes[0].program,s.program)
    assert.deepEqual(view.shots.map(b=>b.owner),w.shots.map(b=>1-b.owner))
    shots+=view.effects.filter(e=>e.kind==='shot'&&!e.id).length
  }
  const [me,rival]=mirror(w).heroes
  assert.ok(shots&&me.hp<rival.hp)
})

test('the pilot rams with a rocket that would scatter around the target',()=>{
  const {wins,dealt}=share(check('Управляемая ракета').sum)
  assert.ok(wins>15&&dealt>45,wins+' '+dealt)
})

test('the pilot raises a shield bound to Space, also when the field comes from on.tick',()=>{
  const [,source]=samples.find(([n])=>n==='Подпитка щита')
  const later=source.replace(/\n  shield\.field\([^\n]*/,'').replace(/let shield, bolt/,'let shield').replace(/\non\.press\("LMB"[\s\S]*$/,'')+
    '\non.tick(p => p.field(90, "reflect"))'
  for(const code of [source,later]){
    const s=new Sparring(compile(code),pool.filter(r=>r.name==='Узкий веер'),4)
    let raised=0
    for(let i=0;i<4;i++){
      const w=arrange(s.me,s.rivals[0],i)
      for(let t=0;t<LENGTH&&!w.heroes.some(h=>h.dead);t++){
        step(w,bots(w,true))
        raised+=w.shots.some(b=>!b.owner&&b.field)?1:0
      }
    }
    assert.ok(raised>30,String(raised))
  }
})

test('comments do not make another program, a number does',()=>{
  const [,source]=samples.find(([n])=>n==='Мина')
  assert.ok(alike(compile(source),compile('// note\n\n'+source)))
  assert.ok(!alike(compile(source),compile(source.replace('45','44'))))
})
