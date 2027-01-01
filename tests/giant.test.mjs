import test from 'node:test'
import assert from 'node:assert/strict'
import {HZ,idle,kits,MAX_EVENTS,MAX_SHOTS,slots,validKit} from '../src/abilities.ts'
import {ARRIVAL,GIANT_FIRST,GIANT_HP,GIANT_PRIZE,GIANT_R,GIANT_REST,guise,guises,landing,shares,wound} from '../src/giant.ts'
import {DRIP,PUSH_LIMIT} from '../src/lab.ts'
import {compile} from '../src/lab-compiler.ts'
import {distance,R,valid} from '../src/map.ts'
import {Journal} from '../src/journal.ts'
import {Room} from '../src/room.ts'
import {bots,create,createBattle,labState,ranking,step,summon} from '../src/world.ts'
import {kit,network,quiet} from './network.mjs'

const far=i=>({x:-1800+i*200,y:-1380})
// The boss stands still in an empty corner, heroes wait along the same wall.
function arena(n=4,codes){
  const w=create(kits[0],'free',13)
  w.heroes=w.heroes.slice(0,n)
  w.crates=[];w.gems=[]
  if(codes)w.codes=codes
  summon(w)
  for(const h of w.heroes)Object.assign(h,{p:far(h.id),prev:far(h.id),shield:0})
  const boss=w.heroes[n]
  Object.assign(boss,{p:{x:0,y:-1200},prev:{x:0,y:-1200},dead:0,hp:GIANT_HP})
  return {w,boss}
}
const round=(owner,p,power=100,more={})=>({owner,p:{...p},aim:0,speed:0,power,life:9,radius:5,turn:0,bounces:0,split:false,blast:false,...more})
const hit=(w,boss,...hits)=>{
  w.shots=hits.map(([owner,power])=>round(owner,boss.p,power))
  step(w,{})
  return w.effects.find(e=>e.kind==='burst'&&e.id===boss.id)
}

test('he waits, shows the place for five seconds and comes to the zone',()=>{
  const w=summon(create()),boss=w.heroes[13]
  assert.equal(boss.dead,GIANT_FIRST)
  for(const h of w.heroes)if(!h.giant)h.dead=1e7
  while(boss.dead>ARRIVAL-1)step(w,{})
  const place={...boss.p}
  assert.ok(valid(place,GIANT_R)&&distance(place,w.zone)<300,JSON.stringify(place))
  let wait=0
  while(boss.dead){step(w,{});wait++}
  assert.equal(wait,ARRIVAL-1)
  assert.deepEqual([boss.p,boss.hp,boss.shield>0],[place,GIANT_HP,true])
  // Wherever the zone is, there is room for him.
  for(let i=0;i<500;i++){
    w.zone={x:42+1150*Math.sin(i/500*2*Math.PI),y:-12+650*Math.sin(i/500*4*Math.PI)}
    const p=landing(w)
    assert.ok(valid(p,GIANT_R)&&distance(p,w.zone)<=300)
  }
})

test('the prize is shared by damage, no matter who strikes last',()=>{
  const {w,boss}=arena()
  hit(w,boss,[0,100],[1,100]);hit(w,boss,[0,100])
  boss.hp=100
  const e=hit(w,boss,[2,100])
  assert.deepEqual(e.parts,[[0,500],[1,250],[2,250]])
  assert.deepEqual(w.heroes.slice(0,4).map(h=>h.score),[500,250,250,0])
  // He is not a fight won: no victory, no streak, nothing for the table.
  assert.ok(w.heroes.every(h=>!h.kills&&!h.streak))
  assert.ok(!ranking(w).includes(boss))
  assert.deepEqual([boss.dead,boss.giant],[GIANT_REST,[]])
  // The next visit starts from zero.
  Object.assign(boss,{dead:0,hp:100})
  assert.deepEqual(hit(w,boss,[3,100]).parts,[[3,GIANT_PRIZE]])
})

test('shares do not depend on the order of blows and add up to the prize',()=>{
  const hits=[[3,40],[0,7],[2,311],[1,90],[0,52]]
  const sum=list=>list.reduce((all,[id,n])=>wound(all,new Map([[id,n]])),[])
  assert.deepEqual(shares(sum(hits)),shares(sum([...hits].reverse())))
  const total=shares(sum(hits)).reduce((n,[,p])=>n+p,0)
  assert.ok(Math.abs(total-GIANT_PRIZE)<=2,String(total))
  // A scratch is worth nothing, and nobody is paid zero.
  assert.deepEqual(shares([[0,1],[1,5000]]),[[1,GIANT_PRIZE]])
})

test('a hero who falls to him loses the price, but has nobody to take revenge on',()=>{
  const {w,boss}=arena(),[a]=w.heroes
  Object.assign(a,{streak:4,grudge:2,hp:10})
  w.shots=[round(boss.id,a.p,20)]
  step(w,{})
  assert.deepEqual([a.killer,a.streak,a.grudge],[boss.id,undefined,2])
  assert.deepEqual([boss.score,boss.streak],[0,undefined])
})

test('his body is hit at the edge by rounds, blasts and fast bullets',()=>{
  const {w,boss}=arena()
  const taken=shot=>{const before=boss.hp;w.shots=[shot];step(w,{});return before-boss.hp}
  const side=d=>({x:boss.p.x+d,y:boss.p.y})
  assert.equal(taken(round(0,side(GIANT_R+4),10)),10)
  assert.equal(taken(round(0,side(GIANT_R+6),10)),0)
  // A bullet crosses the whole body in one step.
  assert.equal(taken(round(0,side(-90),10,{speed:180})),10)
  assert.equal(taken(round(0,side(92+GIANT_R-1),30,{blast:true,life:1})),30)
  assert.equal(taken(round(0,side(92+GIANT_R+1),30,{blast:true,life:1})),0)
  // Two bodies at once: the round belongs to the one whose edge is closer.
  const [,b]=w.heroes
  b.prev=b.p=side(GIANT_R+R-2)
  assert.equal(taken(round(0,side(GIANT_R-1),10)),0)
  assert.equal(b.hp,90)
})

test('a mine feels his side, a mirror inside him is too late and a funnel cannot carry him away',()=>{
  const mine=compile('let m\non.press("LMB", () => {\n  m = projectile.create({speed: 80, energy: 40})\n  m.stop()\n})\non.tick(p => {\n  if (p.near(60)) p.burst()\n})')
  const code=labState(mine),{w,boss}=arena(1,{0:code}),[me]=w.heroes
  me.prev=me.p={x:boss.p.x+GIANT_R+30,y:boss.p.y}
  step(w,{0:{...idle,fire:true}})
  for(let t=0;t<60&&boss.hp===GIANT_HP;t++)step(w,{})
  assert.ok(boss.hp<GIANT_HP,code.error)

  // The round meets his side before the mirror behind it.
  const mirror=arena(4,{1:labState(mine)}),{x,y}=mirror.boss.p
  mirror.w.shots=[round(0,{x:x-100,y},10,{speed:70}),round(1,{x:x-30,y},50,{born:0,skip:mirror.boss.id,field:{radius:12,mode:'reflect',line:1}})]
  step(mirror.w,{})
  assert.deepEqual(mirror.boss.giant,[[0,10]])

  const pull=arena(4),start={...pull.boss.p}
  pull.w.codes={0:labState(mine)}
  for(let t=0;t<60;t++){
    pull.w.shots=Array.from({length:8},()=>round(0,{x:300,y:-1200},90,{born:0,handle:'m',life:99,push:{reach:600,force:-900}}))
    step(pull.w,{})
  }
  assert.ok(distance(start,pull.boss.p)<=60*PUSH_LIMIT/4+.01,String(distance(start,pull.boss.p)))
})

test('poison and slow work on him, repairs, loot and the zone do not',()=>{
  const {w,boss}=arena()
  boss.poison=[[0,20]]
  for(let t=0;t<DRIP;t++)step(w,{})
  assert.ok(boss.hp<GIANT_HP&&boss.giant[0][0]===0)
  w.gems=[{...boss.p,wait:0}]
  w.crates=[{...boss.p,hp:0,wait:500,loot:true}]
  boss.energy=10;boss.hp=90;delete boss.poison
  w.zone={...boss.p}
  step(w,{})
  assert.deepEqual([w.gems[0].wait,w.crates[0].loot,boss.hp],[0,true,90])
  assert.equal(w.control,-1)
})

test('three kits of the workshop follow his health and stay within common limits',()=>{
  assert.ok(guises.every(validKit))
  assert.deepEqual([GIANT_HP,GIANT_HP/2,1].map(hp=>guise(hp)),guises)
  const w=summon(create()),boss=w.heroes[13],seen=new Set()
  boss.dead=ARRIVAL
  let fallen=0
  for(let t=0;t<90*HZ&&!fallen;t++){
    step(w,bots(w,true))
    if(!boss.dead)seen.add(boss.kit.name)
    const own=w.shots.filter(s=>s.owner===13),waves=w.queue.filter(e=>e.owner===13)
    assert.ok(own.concat(waves.flatMap(e=>e.packets)).reduce((n,s)=>n+slots(s),0)<=MAX_SHOTS&&waves.length<=MAX_EVENTS)
    assert.ok(valid(boss.p,GIANT_R-.01)&&boss.energy>=0&&boss.energy<=100)
    fallen=w.effects.some(e=>e.kind==='burst'&&e.id===13)?t:0
  }
  // The bots come from all around and finish him together.
  assert.ok(fallen,'left '+boss.hp)
  assert.deepEqual([...seen],guises.map(k=>k.name))
  assert.ok(w.effects.find(e=>e.parts&&e.kind==='burst').parts.length>2)
})

test('bots near him stop hunting a player and shoot at him',()=>{
  const {w,boss}=arena(3),[me,a,b]=w.heroes
  for(const [h,x] of [[me,-330],[a,-300],[b,250]])h.prev=h.p={x:boss.p.x+x,y:boss.p.y}
  for(let t=0;t<60;t++){
    const inputs=bots(w)
    for(const h of [a,b])if(inputs[h.id].fire)
      assert.ok(Math.abs(Math.sin(inputs[h.id].aim-Math.atan2(boss.p.y-h.p.y,boss.p.x-h.p.x)))<.2)
    step(w,{})
  }
  boss.dead=100
  assert.ok(Math.abs(Math.sin(bots(w)[1].aim-Math.atan2(me.p.y-a.p.y,me.p.x-a.p.x)))<.2)
})

test('a network player sees him, is paid by the host and cannot take his seat',()=>{
  const net=network([{loadout:{kit},play:()=>idle}],{rtt:60}),{room,links:[l]}=net,boss=room.world.heroes[13]
  quiet(room)
  net.run(1,20)
  Object.assign(boss,{dead:0,hp:700,shield:0,p:{x:-1000,y:-1390},prev:{x:-1000,y:-1390}})
  net.run(20,60)
  const seen=l.remote.view(60*1000/HZ).heroes.find(h=>h.giant)
  assert.deepEqual([seen.id,seen.hp,seen.kit.name],[13,700,guise(700).name])
  boss.hp=50
  room.world.shots.push(round(l.seat.id,boss.p))
  const sparks=[]
  for(let t=60;t<90;t++){net.frame(t);sparks.push(...l.remote.effects(t*1000/HZ))}
  assert.deepEqual(sparks.find(e=>e.kind==='burst').parts,[[0,GIANT_PRIZE]])
  assert.equal(l.remote.mini.heroes[0].score,GIANT_PRIZE)
  // A player who takes the seat of a bot is not paid for the bot's work.
  const full=new Room(),giant=full.world.heroes[13]
  giant.giant=[[0,50],[1,70]]
  full.join('А',{kit},'a')
  assert.deepEqual(giant.giant,[[1,70]])
  for(let i=1;i<20;i++)full.join('П'+i,{kit},'t'+i)
  assert.ok(!full.seats.has(13)&&full.players()[13].giant)
})

test('the battle with code has him too, and the journal does not count him as a victory',()=>{
  const w=summon(createBattle(compile('let p\non.press("LMB", () => {\n  p = projectile.create({speed: 600, energy: 40})\n})'))),journal=new Journal()
  assert.ok(w.heroes[13].giant&&!w.codes[13])
  journal.feed({...w,effects:[{kind:'burst',id:13,source:0,p:{x:0,y:0},parts:[[0,300]]}]},5)
  assert.match(journal.report(),/Босс/)
  assert.match(journal.report(),/Побед 0/)
})
