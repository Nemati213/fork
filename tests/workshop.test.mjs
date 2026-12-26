import test from 'node:test'
import assert from 'node:assert/strict'
import {examples,kits,volley,idle,abilityCost,shotCost,plan,slots,validKit,comboWarning} from '../src/abilities.ts'
import {spawn,pathOf,finishStep,traceShot} from '../src/flight.ts'
import {readLibrary,persist,load} from '../src/library.ts'
import {create,step} from '../src/world.ts'
const base={energy:100,cool:0,dashCool:0,p:{x:0,y:0},held:false,active:0,pending:0}
const mod=opts=>({...kits[0],...opts})
const single=opts=>volley(mod({count:1,...opts}),0)[0].packets[0]

test('all templates and custom barrel angles go through the same validated plan',()=>{
  for(const k of examples){
    assert.ok(validKit(k),k.name)
    const out=plan(base,k,{...idle,fire:true})
    assert.equal(out.energy,100-shotCost(k))
    const aux=plan(base,k,{...idle,dash:true})
    assert.equal(aux.energy,100-abilityCost(k))
  }
  const k=mod({layout:'manual',angles:[-90,0,180]})
  assert.deepEqual(volley(k,0)[0].packets.map(p=>p.aim),[-Math.PI/2,0,Math.PI])
  assert.ok(!validKit({...k,angles:[0,0]}))
  assert.ok(!validKit({...k,speed:300}))
})

test('wall reflection uses remaining travel and hits on the return path',()=>{
  const s=spawn(single({bounce:true}),{x:330,y:0},0,0)
  const parts=pathOf(s)
  assert.equal(parts.length,2)
  assert.ok(Math.abs(parts[1].b.x-326)<.01)
  assert.equal(s.bounces,1)
  assert.equal(finishStep(s,parts[1]).length,1)
  const w=create(undefined,'range')
  w.heroes[1].p={x:296,y:0}
  w.shots=[spawn(single({bounce:true}),{x:330,y:0},0,0)]
  step(w,{})
  assert.equal(w.heroes[1].hp,70)
})

test('aim guides match live shells after splitting and reflecting',()=>{
  const k=mod({count:1,bounce:true,split:true,curve:18})
  const w=create(k,'range')
  w.heroes[0].p={x:64,y:-14}
  w.heroes[1].p={x:-750,y:0}
  const [before,...branches]=traceShot(spawn(single(k),w.heroes[0].p,0,0))
  assert.equal(branches.length,2)
  assert.ok(branches.some(points=>points.some((p,i)=>i>0&&p.x<points[i-1].x)))
  for(let i=0;i<10;i++)step(w,{0:{...idle,fire:i===0}})
  assert.deepEqual(w.shots[0].p,before.at(-1))
  for(let i=10;i<24;i++)step(w,{})
  for(const s of w.shots)assert.ok(branches.some(points=>points.some(p=>p.x===s.p.x&&p.y===s.p.y)))
  assert.equal(w.shots.length,2)
})

test('children conserve odd damage, inherit owner, lifetime and reserve slots',()=>{
  const k=mod({power:31,split:true,count:1})
  const w=create(k,'range')
  for(let i=0;i<10;i++)step(w,{0:{...idle,fire:i===0}})
  assert.deepEqual(w.shots.map(s=>s.power),[15,16])
  for(const s of w.shots)assert.ok(s.owner===0&&s.life===34&&slots(s)===1)
  assert.equal(plan({...base,active:35},k,{...idle,fire:true}).energy,100)
  assert.ok(!validKit(mod({count:9,delays:[0,10,20],power:60,split:true})))
})

test('explosion distributes one budget, no self-damage or penetrating a thin corner',()=>{
  const w=create(undefined,'round')
  const [me,a,b,c]=w.heroes
  me.p={x:293,y:0};a.p={x:299,y:0};b.p={x:301,y:53};c.p={x:393,y:60}
  w.shots=[spawn(single({blast:true}),{x:297,y:0},0,0)]
  step(w,{})
  assert.deepEqual(w.heroes.map(h=>h.hp),[100,85,85,100])
})

test('a delayed echo stays at departure and retains its configuration',()=>{
  const k=mod({action:'copy',origin:'start',wait:8})
  const w=create(k,'range'),me=w.heroes[0],start=me.p
  step(w,{0:{...idle,dash:true}})
  assert.equal(me.energy,100-abilityCost(k))
  me.kit=examples[4]
  for(let i=0;i<8;i++)step(w,{0:{...idle,aim:2}})
  assert.equal(w.shots.length,3)
  assert.equal(w.shots[1].p.x,start.x+18)
  assert.equal(me.energy,100-abilityCost(k)+8)
})
test('orbital volleys and primary attacks share capacity and cannot partly pay',()=>{
  const k=mod({direction:'stay',action:'orbit',force:24,wait:4,delays:[0,12]})
  const out=plan(base,k,{...idle,dash:true,fire:true})
  assert.equal(out.waves.length,3)
  assert.equal(out.cool,0)
  assert.equal(out.energy,100-abilityCost(k))
  assert.equal(out.waves.flatMap(w=>w.packets).reduce((a,p)=>a+p.power,0),24)
  const refused=plan({...base,pending:1},k,{...idle,dash:true})
  assert.equal(refused.energy,100)
  assert.equal(refused.dashCool,0)
})
test('local library admits validated settings only',()=>{
  const saved=[mod({name:'Луна'})],selected=examples.length
  assert.deepEqual(readLibrary(JSON.stringify({saved,selected})),{saved,selected})
  for(const raw of ['{','null',JSON.stringify({saved:[{...saved[0],power:999}]}),JSON.stringify({saved:[null]})]){
    assert.equal(readLibrary(raw).saved.length,0)
  }
})

test('a stale tab cannot replace kits saved in another tab',()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  let data=null
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:()=>data,setItem:(_,s)=>{data=s}
  }})
  try{
    const saved=[mod({name:'Развилка'})]
    assert.equal(persist(saved,examples.length,[]),'')
    assert.match(persist([],0,[]),/другой вкладке/)
    assert.deepEqual(load().saved,saved)
    assert.equal(persist([],0,saved),'')
    assert.deepEqual(load().saved,[])
  }finally{
    if(original)Object.defineProperty(globalThis,'localStorage',original)
    else delete globalThis.localStorage
  }
})

test('workshop warnings match the actual simultaneous input limits',()=>{
  const cases=[
    [mod({power:60,action:'pulse',force:24}),/энергии/],
    [mod({count:5,delays:[0,12,24],split:true,power:30,action:'pulse'}),/снарядов/],
    [mod({delays:[0,12],action:'orbit',wait:5}),/очереди/],
    [mod({direction:'back',action:'orbit',origin:'start',split:true,bounce:true}),/^$/]
  ]
  for(const [k,warning] of cases){
    assert.ok(validKit(k))
    assert.match(comboWarning(k),warning)
    const out=plan(base,k,{...idle,dash:true,fire:true})
    assert.equal(Boolean(out.error),Boolean(comboWarning(k)))
    assert.equal(out.energy,100-abilityCost(k)-(out.error?0:shotCost(k)))
  }
})

test('replay with changing kits, overlapping waves and reversed players is identical',()=>{
  const a=create(undefined,'round'),b=create(undefined,'round')
  const custom=mod({count:4,layout:'manual',angles:[-90,-10,0,180],power:32,
    delays:[0,12],curve:45,blast:true,bounce:true,split:true,action:'orbit',wait:9,origin:'start'})
  const library=[custom,...examples]
  for(let i=0;i<600;i++){
    const inputs={}
    for(let id=0;id<4;id++){
      const k=library[(Math.floor(i/75)+id)%library.length]
      for(const w of [a,b])w.heroes[id].kit=k
      inputs[id]={x:Math.cos(i/37+id),y:Math.sin(i/23+id),aim:i/55+id,fire:i%6===0,dash:i%75===0}
    }
    b.heroes.reverse()
    step(a,inputs);step(b,inputs)
    assert.deepEqual(a,b)
  }
})
