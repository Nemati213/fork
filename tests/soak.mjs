import assert from 'node:assert/strict'
import {create,step,bots,summon} from '../src/world.ts'
import {health,size} from '../src/giant.ts'
import {valid,distance} from '../src/map.ts'
import {HZ,MAX_SHOTS,MAX_EVENTS,examples,slots} from '../src/abilities.ts'

const world=summon(create())
const times=[],start=performance.now()
let deaths=0,opened=0,shots=0,events=0,repairs=0,lastPositions=[],stalled=0
for(let i=0;i<15*60*HZ;i++){
  if(i%(HZ*10)===0)world.heroes[0].kit=examples[i/(HZ*10)%examples.length]
  const t=performance.now()
  const player={x:Math.cos(i/106),y:Math.sin(i/147),aim:i/93,fire:true,dash:i%121===0}
  step(world,{0:player,...bots(world)})
  times.push(performance.now()-t)
  shots=Math.max(shots,world.shots.length)
  events=Math.max(events,world.queue.length)
  for(const e of world.effects){
    deaths+=+(e.kind==='burst')
    opened+=+(e.kind==='open')
    repairs+=+(e.kind==='repair')
  }
  for(const h of world.heroes){
    assert.ok(valid(h.p,size(h)-.01)&&h.energy>=0&&h.energy<=100&&h.hp>=0&&h.hp<=health(h))
    if(i%HZ===0){
      const future=world.queue.filter(e=>e.owner===h.id)
      assert.ok(future.length<=MAX_EVENTS)
      const reserved=future.flatMap(e=>e.packets).reduce((n,b)=>n+slots(b),0)
      const active=world.shots.reduce((n,b)=>n+(b.owner===h.id?slots(b):0),0)
      assert.ok(reserved+active<=MAX_SHOTS)
    }
    if(i%(HZ*10)===0){
      if(h.id&&lastPositions[h.id]&&distance(h.p,lastPositions[h.id])<5)stalled++
      lastPositions[h.id]=h.p
    }
  }
}
times.sort((a,b)=>a-b)
console.log({ticks:world.tick,elapsed:performance.now()-start,shots,events,opened,deaths,repairs,stalled,
  p95:times[Math.floor(times.length*.95)],p99:times[Math.floor(times.length*.99)],kills:world.heroes.map(h=>h.kills)})
