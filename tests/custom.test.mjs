import test from 'node:test'
import assert from 'node:assert/strict'
import {checkSolvable,parseChallenge,Recorder,TaskError} from '../src/custom.ts'
import {grade,Run} from '../src/challenge.ts'
import {idle} from '../src/abilities.ts'
import {compile} from '../src/lab-compiler.ts'

const shot=e=>`let shot

on.press("LMB", () => {
  shot = projectile.create({speed: 300, energy: ${e}})
})`
const base=()=>({title:' Своя ',topic:'Тема',level:1,story:'Попади',hint:'Энергия',starter:shot(5),par:{energy:30,ops:1},
  scenes:[{name:'Одна',hero:{x:-145,y:40},targets:{1:{x:205,y:40}},duration:2500,
    keys:[{t:0,cursor:{x:205,y:40}},{t:200,fire:true},{t:300,fire:false}],goals:[{kind:'damage',target:1,min:30}]}]})
const edit=change=>{const c=base();change(c);return c}

test('a teacher task is rebuilt from known fields and must be solvable but unsolved by the starter',()=>{
  const c=parseChallenge({...base(),id:'hack',extra:1,scenes:[{...base().scenes[0],evil:true}]},'own-1')
  assert.deepEqual([c.id,c.title,'extra' in c,'evil' in c.scenes[0]],['own-1','Своя',false,false])
  assert.equal(checkSolvable(c,shot(30)).stars,3)
  assert.throws(()=>checkSolvable(c,shot(29)),TaskError)
  assert.throws(()=>checkSolvable({...c,starter:shot(40)},shot(30)),/Заготовка уже решает/)
  assert.deepEqual(parseChallenge(JSON.parse(JSON.stringify(c)),'own-1'),c)
})

test('broken or oversized teacher data is rejected with a readable reason',()=>{
  for(const [name,value] of Object.entries({
    null:null,array:[],title:edit(c=>{c.title='  '}),control:edit(c=>{c.title='a\u202eb'}),level:edit(c=>{c.level=9}),
    starter:edit(c=>{c.starter='while(1){}'}),wall:edit(c=>{c.scenes[0].hero={x:120,y:-200}}),
    nan:edit(c=>{c.scenes[0].hero={x:NaN,y:0}}),outside:edit(c=>{c.scenes[0].targets[1]={x:9000,y:0}}),
    near:edit(c=>{c.scenes[0].targets[1]={x:-140,y:40}}),missing:edit(c=>{c.scenes[0].goals[0].target=3}),
    goal:edit(c=>{c.scenes[0].goals=[{kind:'win'}]}),none:edit(c=>{c.scenes[0].goals=[]}),
    order:edit(c=>{c.scenes[0].keys=[{t:900,fire:true},{t:100}]}),long:edit(c=>{c.scenes[0].duration=1e6}),
    keys:edit(c=>{c.scenes[0].keys=Array(5000).fill({t:0})}),scenes:edit(c=>{c.scenes=Array(9).fill(c.scenes[0])}),
    speed:edit(c=>{c.scenes[0].keys[0].x=50})
  }))assert.throws(()=>parseChallenge(value,'own-1'),TaskError,name)
})

test('recorded play becomes compact keyframes that repeat the same result',()=>{
  const source=`let rocket
on.press("LMB", () => { rocket = projectile.create({speed: 220, energy: 40}) })
on.hold("LMB", () => { rocket.turnToward(input.cursor, 180) })`
  const scene={name:'',hero:{x:-145,y:40},targets:{1:{x:50,y:212}},duration:3000,keys:[],goals:[{kind:'damage',target:1,min:30}]}
  const live=new Run(compile(source),scene),rec=new Recorder()
  while(!live.done){
    // The hand starts at the right and sweeps down to the target.
    const t=live.time,f=Math.min(1,t/900),cursor={x:205-155*f,y:40+172*f}
    const input={...idle,x:t>2000&&t<2300?1:0,fire:t>=200&&t<2500,cursor,aim:Math.atan2(cursor.y-40,cursor.x+145)}
    rec.add(t,input)
    live.step(input)
  }
  const keys=rec.result()
  assert.ok(keys.length<14,'keys: '+keys.length)
  assert.ok(live.result().ok)
  const report=grade(source,{par:{energy:99,ops:9},scenes:[{...scene,keys}]})
  assert.equal(report.ok,true)
  assert.equal(report.energy,live.energy)
})

test('a one-step tap survives recording on every step',()=>{
  const program=compile(shot(30)),scene={name:'',hero:{x:-145,y:40},targets:{},keys:[],duration:1000,goals:[]}
  for(let tap=0;tap<12;tap++){
    const live=new Run(program,scene),rec=new Recorder()
    while(!live.done){
      const input={...idle,fire:live.world.tick===tap,cursor:{x:205,y:40}}
      rec.add(live.time,input);live.step(input)
    }
    const again=new Run(program,{...scene,keys:rec.result()})
    while(!again.done)again.step()
    assert.equal(again.energy,30,'step '+tap)
  }
})
