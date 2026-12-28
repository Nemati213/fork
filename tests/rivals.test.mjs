import test from 'node:test'
import assert from 'node:assert/strict'
import {company,compile,lineup,OWN,starter,rivals,samples as bundled} from '../src/lab-compiler.ts'
import {answers,choices,kind} from '../src/answers.ts'
import {LEARNING} from '../src/bots.ts'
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

test('every battle gets five openers of different kinds, and each of them can fight',()=>{
  const names=new Set(),strong=['Снайпер','Воронка','Зеркальный щит'],fought=new Set()
  for(let n=0;n<40;n++){
    let seed=n*7919+1
    const five=lineup(()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)),pool=rivals(five)
    assert.equal(five.length,5)
    assert.equal(new Set(pool.slice(0,5).map(r=>kind(r.program))).size,5)
    assert.deepEqual(pool.slice(0,5).map(r=>r.name),five)
    // Every answer stays within reach whoever opens the battle.
    for(const name of Object.values(choices).flat())assert.equal(pool.filter(r=>r.name===name).length,1)
    assert.ok(!five.some(name=>strong.includes(name)))
    five.forEach(name=>names.add(name))
    if(five.every(name=>fought.has(name)))continue
    const w=createBattle(rocket,pool)
    for(let t=0;t<20*HZ;t++){
      step(w,bots(w))
      for(const e of w.effects)if(e.kind==='hit')for(const [id] of e.parts)if(w.rivals[id])fought.add(w.rivals[id])
    }
  }
  assert.equal(names.size,12)
  assert.deepEqual([...names].filter(name=>!fought.has(name)),[])
})

test('an own saved program joins the battle and no answer is lost',()=>{
  const own=[{name:'Мина',source:bundled.find(([n])=>n==='Клещи')[1]},{name:'Сломана',source:'let'}]
  for(let n=0;n<12;n++){
    const pool=company(own,()=>(n+.5)/12),w=createBattle(rocket,pool)
    assert.equal(w.rivals[2],'Мина'+OWN)
    assert.deepEqual(w.codes[2].program,compile(own[0].source))
    assert.equal(new Set(pool.map(r=>r.name)).size,pool.length)
    for(const name of Object.values(choices).flat())assert.ok(pool.some(r=>r.name===name),name)
    assert.equal(new Set(Object.values(w.rivals)).size,5)
  }
  // Nothing saved or nothing that still compiles: the usual company.
  for(const none of [[],[own[1]]])assert.ok(company(none).every(r=>!r.name.endsWith(OWN)))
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

test('every kind of program has answers that differ, compile and are played by the pilot',()=>{
  const pool=new Map(samples.map(r=>[r.name,r.program])),seen=new Set(bundled.map(([,source])=>kind(compile(source))))
  assert.deepEqual([...seen].sort(),Object.keys(choices).sort())
  for(const [group,names] of Object.entries(choices)){
    assert.ok(names.length>=2&&new Set(names.map(n=>kind(pool.get(n)))).size>=2,group)
    for(const name of names)assert.ok(pool.has(name),name)
  }
  assert.equal(kind(rocket),'cursor')
  assert.deepEqual(answers(rocket),choices.cursor)
  // The pilot fires each of them at an enemy who shoots back, and stays inside the quotas.
  for(const name of new Set(Object.values(choices).flat())){
    const w=createBattle(rocket,samples),bot=w.heroes[2],foe=w.heroes[1]
    w.crates=[]
    for(const h of w.heroes)if(h!==bot&&h!==foe)h.dead=1e6
    bot.p=bot.prev={x:-120,y:40}
    foe.p=foe.prev={x:120,y:40}
    w.codes[2]=labState(pool.get(name))
    w.rivals[2]=name
    let shots=0
    for(let t=0;t<12*HZ;t++){
      step(w,bots(w))
      shots+=w.effects.filter(e=>e.kind==='shot'&&e.id===2).length
      assert.ok(w.shots.filter(s=>s.owner===2).reduce((n,s)=>n+slots(s),0)<=MAX_SHOTS)
    }
    assert.ok(shots>2,name+' '+shots)
  }
})

test('a rival answers only after a death by an experienced player and never doubles a program',()=>{
  const fall=(kills,killer,program=rocket)=>{
    const w=createBattle(program,samples)
    w.heroes[0].kills=kills
    const h=w.heroes[2]
    Object.assign(h,{dead:3,killer,hp:0})
    w.shots.push({owner:2,p:{...h.p},aim:0,speed:0,power:3,life:200,radius:9,turn:0,bounces:0,split:false,blast:false,born:0,handle:'a'})
    const before=structuredClone(w.rivals)
    for(let t=0;t<4;t++)step(w,{})
    return {w,before,h}
  }
  const [first]=answers(rocket)
  const {w,before,h}=fall(LEARNING,0)
  assert.equal(before[2],'Мина')
  assert.equal(w.rivals[2],first)
  assert.equal(w.codes[2].program,samples.find(r=>r.name===first).program)
  assert.deepEqual([w.answered.id,w.answered.name],[2,first])
  assert.ok(!h.dead&&!w.shots.some(s=>s.owner===2),'the old rounds are gone')
  for(const [kills,killer] of [[LEARNING-1,0],[LEARNING,5]]){
    const same=fall(kills,killer)
    assert.deepEqual(same.w.rivals,same.before)
    assert.equal(same.w.answered,undefined)
  }
  // One after another they take different answers, and when all are taken nobody changes.
  for(const id of [4,6,8,12]){
    Object.assign(w.heroes[id],{dead:3,killer:0,hp:0})
    for(let t=0;t<4;t++)step(w,{})
  }
  const played=Object.values(w.rivals)
  assert.equal(new Set(played).size,played.length,played.join())
  for(const name of answers(rocket))assert.ok(played.includes(name),name)
  // Another program of the player calls for other answers.
  changeProgram(w,samples.find(r=>r.name==='Дрон-стрелок').program)
  assert.notDeepEqual(answers(w.codes[0].program),answers(rocket))
})

test('battles with answers replay exactly for any order of heroes',()=>{
  const seek=samples.find(r=>r.name==='Самонаведение').program
  const play=reverse=>{
    const w=createBattle(seek,samples),log=[]
    w.heroes[0].kills=LEARNING
    for(let t=0;t<60*HZ;t++){
      // The same small pilot plays for the hero.
      w.rivals[0]='Самонаведение'
      const input=bots(w,true)
      delete w.rivals[0]
      if(reverse&&t%9===0)w.heroes.reverse()
      step(w,input)
      if(w.answered?.tick===w.tick)log.push([t,w.answered.id,w.answered.name])
    }
    return [log,w.heroes.map(h=>[h.p,h.hp,h.kills]),w.rivals]
  }
  const once=play(false)
  assert.deepEqual(play(true),once)
  assert.ok(once[0].length>0,'somebody answered in a minute')
})

test('the program that beat the player keeps its name while its owner takes another one',()=>{
  const w=createBattle(rocket,samples),[me]=w.heroes,rival=w.heroes.find(h=>h.id===2)
  for(const h of w.heroes)if(h!==me&&h!==rival)h.dead=1e6
  const shot=(owner,target)=>({owner,p:{x:target.p.x-20,y:target.p.y},aim:0,speed:9,radius:9,power:50,life:60,turn:0,bounces:0,blast:false,split:false})
  Object.assign(me,{p:{x:0,y:40},prev:{x:0,y:40},shield:0,hp:20,kills:LEARNING})
  Object.assign(rival,{p:{x:140,y:40},prev:{x:140,y:40},shield:0,hp:20})
  // The rival falls first and returns first, with an answer.
  w.shots=[shot(0,rival)]
  step(w,{})
  w.shots=[shot(2,me)]
  for(let t=0;t<9;t++)step(w,{})
  assert.ok(rival.dead&&me.dead>rival.dead&&me.killer===2)
  while(rival.dead)step(w,{})
  assert.ok(me.dead)
  assert.equal(w.beaten,'Мина')
  assert.notEqual(w.rivals[2],'Мина')
})
