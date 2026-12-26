// Fifteen minutes of a full room, host work only: input, step, snapshots and JSON.
//   node tests/net-soak.mjs [kits|programs|mixed] [minutes]
import assert from 'node:assert/strict'
import {examples,HZ,idle,MAX_SHOTS} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {Room,SEATS,SNAPSHOT_TICKS} from '../src/room.ts'
import {valid} from '../src/map.ts'

const [mode='mixed',minutes='15']=process.argv.slice(2),room=new Room()
const load=n=>mode==='kits'||mode==='mixed'&&n%2?{kit:examples[n%examples.length]}:
  {program:compile(samples[(n*3)%samples.length][1]),title:samples[(n*3)%samples.length][0]}
const seats=Array.from({length:SEATS},(_,i)=>room.join('П'+i,load(i),'t'+i))
const times=[],ticks=Number(minutes)*60*HZ
let bytes=0,sent=0,shots=0
const before=process.memoryUsage().heapUsed
for(let t=1;t<=ticks;t++){
  const lists=seats.map((s,i)=>JSON.stringify([{...idle,seq:t,x:Math.cos(t/60+i),y:Math.sin(t/43+i),aim:Math.atan2(Math.sin(t/25+i),Math.cos(t/25+i)),
    fire:(t+i*7)%50<25,dash:(t+i*11)%120<3,cursor:{x:room.hero(s.id).p.x+300*Math.cos(t/25+i),y:room.hero(s.id).p.y+300*Math.sin(t/25+i)}}]))
  const start=performance.now()
  seats.forEach((s,i)=>room.receive(s,JSON.parse(lists[i])))
  if(t%(HZ*20)===0)room.equip(seats[t/(HZ*20)%SEATS],load(t/(HZ*20)))
  room.tick()
  if(t%SNAPSHOT_TICKS===0)for(const s of seats){bytes+=JSON.stringify(room.snapshot(s)).length;sent++}
  times.push(performance.now()-start)
  shots=Math.max(shots,room.world.shots.length)
  if(t%HZ===0){
    for(const h of room.world.heroes)assert.ok(valid(h.p,23.99)&&h.energy>=0&&h.energy<=100)
    for(const s of seats)assert.ok(room.world.shots.filter(b=>b.owner===s.id).length<=MAX_SHOTS)
  }
}
times.sort((a,b)=>a-b)
const at=q=>+times[Math.floor((times.length-1)*q)].toFixed(2)
globalThis.gc?.()
console.log(mode,{ticks,p50:at(.5),p95:at(.95),p99:at(.99),max:at(1),snapshot:Math.round(bytes/sent),shots,
  heapMB:Math.round((process.memoryUsage().heapUsed-before)/1e6)})
