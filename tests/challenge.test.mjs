import test from 'node:test'
import assert from 'node:assert/strict'
import {grade,Run} from '../src/challenge.ts'
import {challenges} from '../src/challenges.ts'
import {compile,samples} from '../src/lab-compiler.ts'

const first=challenges[0]
test('grading is repeatable and reports compile errors with a line',()=>{
  const good=first.starter.replace('energy: 10','energy: 30')
  const report=grade(good,first)
  assert.deepEqual(report,grade(good,first))
  assert.equal(report.ok,true)
  assert.equal(report.stars,3)
  assert.equal(grade(first.starter,first).ok,false)
  const broken=grade('let a\nfetch("x")',first)
  assert.equal(broken.line,2)
  assert.deepEqual([broken.ok,broken.passed,broken.total,broken.scenes],[false,0,2,[]])
  assert.equal(grade(good.replace('energy: 30','energy: 40'),first).stars,2)
})

test('a run counts spent energy over several presses, blocked damage and lost health',()=>{
  const hero={x:-145,y:40},bot={x:50,y:40}
  const press=[200,900,1600].flatMap(t=>[{t,fire:true},{t:t+100,fire:false}])
  const shots=new Run(compile(first.starter),{name:'',hero,targets:{},keys:press,duration:2500,goals:[]})
  while(!shots.done)shots.step()
  assert.equal(shots.energy,30)
  const scene={name:'',hero,targets:{2:bot},armed:true,still:true,duration:4000,
    keys:[{t:0,cursor:bot,fire:true},{t:100,fire:false}],goals:[{kind:'hp',min:100},{kind:'blocked',min:14}]}
  const play=source=>{const r=new Run(compile(source),scene);while(!r.done)r.step();return r.result()}
  assert.equal(play(samples.find(([n])=>n==='Зеркальный щит')[1]).ok,true)
  const open=play(first.starter)
  assert.equal(open.ok,false)
  assert.ok(open.goals[0].value<100)
})

test('unused targets stay out of the scene and the cursor glides between keyframes',()=>{
  const run=new Run(compile(first.starter),{name:'',hero:{x:-145,y:40},targets:{},duration:1000,goals:[],
    keys:[{t:0,cursor:{x:0,y:0}},{t:1000,cursor:{x:100,y:50}}]})
  while(run.time<500)run.step()
  const {cursor}=run.input()
  assert.ok(Math.abs(cursor.x-50)<1e-6&&Math.abs(cursor.y-25)<1e-6)
  assert.ok(run.world.heroes.slice(1).every(h=>Math.abs(h.p.x)>1800))
})
