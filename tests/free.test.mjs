import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,bots,ROUND,ranking} from '../src/world.ts'
import {CRATE_HP,KILL_VALUE,REFILL,REVENGE} from '../src/arena.ts'
import {idle, HZ} from '../src/abilities.ts'
import {distance,docks,valid} from '../src/map.ts'

const shot=(p,owner,power)=>({owner,p,aim:0,power,life:5})
test('free play continues past 90 seconds, with all spawns and resources accessible',()=>{
  const w=create()
  assert.equal(w.heroes.length,13)
  for(const p of [...w.heroes.map(h=>h.p),...w.crates,...w.gems,...docks])assert.ok(valid(p))
  w.tick=ROUND-1
  for(let i=0;i<60;i++)step(w,bots(w))
  assert.equal(w.tick,ROUND+59)
})
test('a destroyed crate pays once and its drop heals once, then regenerates',()=>{
  const w=create()
  const b=w.crates[0]
  w.shots.push(shot(b,1,16),shot(b,0,20))
  step(w,{})
  assert.equal(b.hp,0)
  assert.equal(w.heroes[0].score,25)
  assert.equal(w.heroes[1].score,0)
  assert.ok(b.loot)
  const me=w.heroes[0]
  me.p={x:b.x,y:b.y}
  me.hp=30;me.energy=10
  step(w,{})
  assert.equal(me.hp,60)
  assert.ok(me.energy>=50)
  assert.ok(!b.loot)
  step(w,{})
  assert.equal(me.hp,60)
  assert.ok(b.wait>REFILL-5)
  b.wait=1
  step(w,{})
  assert.equal(b.hp,CRATE_HP)
})
test('contested circle, alone bonus and combat credit persist after respawn',()=>{
  const w=create()
  const [me,other]=w.heroes
  w.heroes[3].p=docks[2]
  me.p=w.zone;other.p=w.zone
  for(let i=0;i<12;i++)step(w,{})
  assert.equal(me.score,0)
  w.shots.push(shot(me.p,0,100))
  step(w,{})
  assert.equal(me.score,100)
  assert.equal(me.kills,1)
  assert.ok(other.dead)
  for(let i=0;i<HZ-1;i++)step(w,{})
  assert.equal(me.score,110)
  w.shots.push(shot(me.p,1,100))
  step(w,{})
  assert.ok(me.dead)
  for(let i=0;i<HZ*2;i++)step(w,{})
  assert.equal(me.hp,100)
  assert.ok(valid(me.p))
  assert.equal(me.score,110)
  // The other one had a score to settle.
  assert.equal(other.score,KILL_VALUE+REVENGE)
  assert.equal(ranking(w)[0],other)
})
test('repair docks pause on damage and never exceed max health',()=>{
  const w=create()
  const me=w.heroes[0]
  me.p=docks[0]
  w.shots.push(shot(me.p,1,8))
  for(let i=0;i<HZ*2;i++)step(w,{})
  assert.equal(me.hp,92)
  for(let i=0;i<HZ;i++)step(w,{})
  assert.equal(me.hp,100)
})
test('free arena input replay is independent of iteration order',()=>{
  const a=create(),b=create()
  for(let i=0;i<720;i++){
    const player={...idle,aim:i/20,fire:true,dash:i%103===0,y:Math.sin(i/50)}
    b.heroes.reverse()
    step(a,{0:player,...bots(a)})
    step(b,{0:player,...bots(b)})
    if(i%60===59)assert.deepEqual(a,b)
  }
})
test('only the closest bot attacks a hero, and the next one takes over',()=>{
  const w=create(),[me,near,far]=w.heroes
  for(const h of w.heroes.slice(3))h.dead=9999
  // Open ground. Both bots see the hero, and the hero stands between them.
  me.p={x:-20,y:40};near.p={x:120,y:40};far.p={x:-180,y:40}
  const aimed=id=>{
    let n=0
    for(w.tick=0;w.tick<400;w.tick++){
      const i=bots(w)[id],to=Math.atan2(me.p.y-w.heroes[id].p.y,me.p.x-w.heroes[id].p.x)
      n+=+(i?.fire&&Math.cos(i.aim-to)>.9)
    }
    return n
  }
  assert.ok(aimed(1)>0)
  assert.equal(aimed(2),0)
  near.dead=9999
  assert.ok(aimed(2)>0)
})
test('bots go easy on a hero without wins in the free battle only',()=>{
  const volleys=(mode,kills)=>{
    const w=create(undefined,mode),[me,bot]=w.heroes
    for(const h of w.heroes.slice(2))h.dead=9999
    me.p={x:-20,y:40};bot.p={x:120,y:40};me.kills=kills
    let n=0,wide=0
    for(w.tick=0;w.tick<2000;w.tick++){
      const i=bots(w)[1]
      n+=+i.fire
      wide=Math.max(wide,Math.abs(Math.abs(i.aim)-Math.PI))
    }
    return {n,wide}
  }
  const first=volleys('free',0),later=volleys('free',3)
  assert.ok(later.n>first.n*1.4&&first.wide>later.wide*1.5)
  assert.deepEqual(volleys('round',0),later)
})
test('a newcomer who only stands and shoots gets time to look around',()=>{
  const w=create(),me=w.heroes[0]
  let t=0
  for(;!me.dead&&t<HZ*60;t++){
    const foe=w.heroes.filter(h=>h!==me&&!h.dead).sort((a,b)=>distance(a.p,me.p)-distance(b.p,me.p))[0]
    step(w,{0:{...idle,aim:Math.atan2(foe.p.y-me.p.y,foe.p.x-me.p.x)+.2*Math.sin(t),fire:t%HZ===0},...bots(w)})
  }
  assert.ok(t>HZ*6,'died after '+t/HZ+' s')
})
