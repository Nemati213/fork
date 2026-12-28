import test from 'node:test'
import assert from 'node:assert/strict'
import {HZ,idle,kits} from '../src/abilities.ts'
import {bots,create,RETURN,step} from '../src/world.ts'
import {Replay} from '../src/replay.ts'
import {Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'

// A hero who stands still until the bots kill him. each sees the world after every step.
function death(replay,each=()=>{}){
  const w=create()
  for(let t=0;t<60*90&&!w.heroes[0].dead;t++){
    step(w,{...bots(w),0:idle})
    replay.feed(w);each(w)
  }
  assert.ok(w.heroes[0].dead,'the hero has to die')
  return w
}

test('a death is shown once from the first kept moment to the last and ends before the return',()=>{
  const replay=new Replay(),w=death(replay),ticks=[],seen=[]
  const {killer}=w.heroes[0],end=w.tick
  assert.equal(replay.frames.length,72)
  assert.ok(replay.frames.at(-1).effects.some(e=>e.kind==='burst'&&e.id===0))
  let starts=0
  for(;;){
    for(const fraction of [0,.5]){
      const past=replay.show(w,fraction)
      if(!past)continue
      starts+=Number(past.start)
      ticks.push(past.world.tick+past.fraction)
      seen.push(...past.fresh.map(f=>f.tick))
      assert.equal(past.world.focus,killer)
      assert.ok(past.fraction>=0&&past.fraction<1)
    }
    step(w,{...bots(w),0:idle})
    replay.feed(w)
    if(!w.heroes[0].dead)break
  }
  assert.equal(starts,1)
  assert.ok(ticks.every((t,i)=>!i||t>=ticks[i-1]),'the time never runs back')
  assert.deepEqual(seen,Array.from({length:72},(_,i)=>end-71+i))
  assert.ok(ticks.length>150&&ticks.length<=2*RETURN)
  // Slower than life, or nobody could follow it.
  assert.ok(72/(ticks.length/2)<.85)
  assert.equal(replay.show(w,0),undefined)
  assert.equal(replay.frames.length,1,'the new life starts a new record')
})

test('the record is a copy and stays small, another battle starts it again',()=>{
  const replay=new Replay(),states=[]
  const w=death(replay,w=>states.push([w.tick,w.heroes.map(h=>[h.p.x,h.p.y,h.hp,h.aim])]))
  for(let i=0;i<30;i++){step(w,bots(w));replay.feed(w)}
  for(const f of replay.frames)assert.deepEqual([f.tick,f.heroes.map(h=>[h.p.x,h.p.y,h.hp,h.aim])],states[f.tick-1])
  const me=replay.frames[0].heroes[0].p
  assert.ok(replay.frames.every(f=>f.shots.every(s=>Math.hypot(s.p.x-me.x,s.p.y-me.y)<1100)))
  const other=create()
  step(other,{})
  replay.feed(other)
  assert.deepEqual(replay.frames.map(f=>f.tick),[1])
})

test('several network frames of one step keep every effect once',()=>{
  const replay=new Replay(),w=create()
  step(w,{})
  const frame=(tick,effects)=>({...w,tick,effects})
  const spark={kind:'wall',id:1,p:{x:0,y:0}}
  replay.feed(frame(5,[spark]));replay.feed(frame(5,[]));replay.feed(frame(5,[{...spark,id:2}]));replay.feed(frame(6,[]))
  assert.deepEqual(replay.frames.map(f=>[f.tick,f.effects.map(e=>e.id)]),[[5,[1,2]],[6,[]]])
})

for(const rate of [60,30])test('a player of a network battle sees the same at '+rate+' frames a second, the fatal hit included',()=>{
  const wire=v=>JSON.parse(JSON.stringify(v)),MS=1000/HZ,room=new Room(),load={kit:kits[0]}
  room.join('A',load,'a')
  const seat=room.join('B',load,'b'),view=new Remote(seat.id,wire(load)),replay=new Replay(),times=[],bursts=[]
  let starts=0,span=0,ended=false
  for(let t=1;t<HZ*90&&!ended;t++){
    room.receive(seat,wire([view.tick(idle)]))
    room.tick()
    if(t%2===0)view.receive(wire(room.snapshot(seat)),t*MS)
    if(t%(HZ/rate))continue
    const w=view.view(t*MS)
    if(!w)continue
    w.effects=view.effects(t*MS)
    replay.feed(w)
    const past=replay.show(w,.5)
    if(past){
      starts+=Number(past.start)
      times.push(past.world.tick+past.fraction)
      assert.equal(past.world.focus,view.swap(room.hero(seat.id).killer))
      bursts.push(...past.fresh.flatMap(f=>f.effects.filter(e=>e.kind==='burst'&&e.id===0)))
      // The hero stands in the picture until the hit that kills him arrives.
      assert.ok(!past.world.heroes[0].dead||past.world===undefined||past.world.effects.some(e=>e.kind==='burst'&&e.id===0))
      span=replay.frames.at(-1).tick-replay.frames[0].tick
    }else ended=starts>0
  }
  assert.ok(ended,'the hero dies and returns')
  assert.equal(starts,1)
  assert.ok(span>60&&span<=71,'1.2 seconds at any frame rate: '+span)
  assert.ok(times.length>rate*.9&&times.every((t,i)=>!i||t>=times[i-1]))
  assert.equal(bursts.length,1)
})

test('a pause, a stalled connection and a missing effect do not spoil the record',()=>{
  const replay=new Replay(),w=create()
  step(w,{})
  const frame=(tick,effects=[],dead=0)=>({...w,tick,effects,heroes:w.heroes.map((h,i)=>i?h:{...h,dead})}),spark={kind:'shot',id:0,p:{x:0,y:0}}
  for(let t=100;t<150;t++)replay.feed(frame(t))
  // The Lab was open for a while.
  replay.feed(frame(400))
  assert.deepEqual(replay.frames.map(f=>f.tick),[400])
  for(let i=0;i<5000;i++)replay.feed(frame(401,[spark]))
  assert.ok(replay.frames.at(-1).effects.length<=200)
  // The burst never comes. The record still ends and is shown.
  for(let t=402;t<440;t++)replay.feed(frame(t,[],t<410?0:RETURN-(t-410)))
  assert.ok(replay.frames.at(-1).tick<=422)
  assert.ok(replay.show(frame(440,[],60),0))
  // A player who joins while his hero is dead has nothing to see.
  const late=new Replay()
  for(let t=1;t<50;t++)late.feed(frame(t,[],RETURN-t))
  assert.equal(late.show(frame(50,[],50),0),undefined)
})

test('a second death after a visit to the Lab does not show the first one',()=>{
  const replay=new Replay(),w=create()
  step(w,{})
  const frame=(tick,dead=0,killer=-1,effects=[])=>({...w,tick,effects,heroes:w.heroes.map((h,i)=>i?h:{...h,dead,killer})})
  const burst=[{kind:'burst',id:0,p:{x:0,y:0}}]
  const die=(tick,killer)=>replay.feed(frame(tick,RETURN,killer,burst))
  for(let t=20;t<100;t++)replay.feed(frame(t))
  die(100,1)
  // Longer than any gap, the record of this death has to stay.
  for(let t=101;t<180;t++)replay.feed(frame(t,RETURN-(t-100),1))
  assert.equal(replay.show(frame(180,RETURN-80,1),0).world.focus,1)
  // He returned and died again behind the Lab.
  for(let t=341;t<380;t++)replay.feed(frame(t,RETURN-(t-320),2))
  assert.equal(replay.show(frame(380,RETURN-60,2),0),undefined)
})

test('two deaths with no frame between them are not mixed',()=>{
  const replay=new Replay(),w=create()
  step(w,{})
  const frame=(tick,dead=0,killer=-1,effects=[])=>({...w,tick,effects,heroes:w.heroes.map((h,i)=>i?h:{...h,dead,killer})})
  const burst=[{kind:'burst',id:0,p:{x:0,y:0}}]
  for(let t=20;t<99;t++)replay.feed(frame(t))
  replay.feed(frame(99,RETURN,1,burst))
  for(let t=100;t<207;t++)replay.feed(frame(t,RETURN-(t-99),1))
  // He came back and fell within one step, the next frame knows only the second death.
  for(let t=208;t<240;t++)replay.feed(frame(t,RETURN-(t-208),2,t===208?burst:[]))
  assert.equal(replay.show(frame(240,RETURN-32,2),0),undefined)
})
