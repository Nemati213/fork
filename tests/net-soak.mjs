// node tests/net-soak.mjs [kits|programs|mixed] [minutes] [--size 16|32] [--ws]
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket,WebSocketServer} from 'ws'
import {examples,HZ,idle,MAX_SHOTS,MAX_EVENTS,slots} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {Room,SNAPSHOT_TICKS,readLoadout} from '../src/room.ts'
import {roomSize,snapshots} from '../host/main.mjs'
import {valid} from '../src/map.ts'
import {size as body} from '../src/giant.ts'

const args=process.argv.slice(2),size=roomSize(args,process.env.SIZE)
const [mode='mixed',minutes='15']=args.filter((v,i)=>v!=='--ws'&&v!=='--size'&&args[i-1]!=='--size')
const ticks=Math.round(Number(minutes)*60*HZ)
assert.ok(['mixed','kits','programs'].includes(mode)&&Number.isSafeInteger(ticks)&&ticks>=SNAPSHOT_TICKS)
const room=new Room(size),count=room.capacity
const load=n=>mode==='kits'||mode==='mixed'&&n%2?{kit:examples[n%examples.length]}:
  {program:compile(samples[(n*3)%samples.length][1]),title:samples[(n*3)%samples.length][0]}
const seats=Array.from({length:count},(_,i)=>room.join('П'+i,load(i),'t'+i))

// Drain every batch before advancing the virtual clock. A fast run must not
// silently benchmark a host skipping frames for slow peers.
async function loopback(){
  const server=new WebSocketServer({host:'127.0.0.1',port:0})
  await once(server,'listening')
  const peers=[],clients=[]
  let received=0,bytes=0,done,batch=0,expected=0
  for(const seat of seats){
    const connected=once(server,'connection')
    const client=new WebSocket('ws://127.0.0.1:'+server.address().port)
    clients.push(client)
    client.on('message',data=>{
      bytes+=data.length
      received++
      if(++batch===expected)done()
    })
    await once(client,'open')
    peers[seat.id]=(await connected)[0]
  }
  return {peers,drain:n=>new Promise(resolve=>{batch=0;expected=n;done=resolve}),close(){
    for(const c of clients)c.terminate()
    for(const p of peers)p.terminate()
    server.close()
    return {received,bytes}
  }}
}

const net=args.includes('--ws')?await loopback():undefined
const times=[],writes=[],drains=[],deliveries=Array(count).fill(0)
let bytes=0,sent=0,shots=0,input=0,step=0,pack=0
globalThis.gc?.()
const before=process.memoryUsage().heapUsed
try{
  for(let t=1;t<=ticks;t++){
    const lists=seats.map((s,i)=>JSON.stringify({type:'input',list:[{...idle,seq:t,x:Math.cos(t/60+i),y:Math.sin(t/43+i),
      aim:Math.atan2(Math.sin(t/25+i),Math.cos(t/25+i)),fire:(t+i*7)%50<25,dash:(t+i*11)%120<3,
      cursor:{x:room.hero(s.id).p.x+300*Math.cos(t/25+i),y:room.hero(s.id).p.y+300*Math.sin(t/25+i)}}]}))
    const change=t%(HZ*20)===0?JSON.stringify(load(t/(HZ*20))):''
    const start=performance.now()
    seats.forEach((s,i)=>room.receive(s,JSON.parse(lists[i]).list))
    if(change)room.equip(seats[t/(HZ*20)%count],readLoadout(JSON.parse(change)))
    const parsed=performance.now()
    room.tick()
    const advanced=performance.now()
    const frames=[],encode=snapshots(room)
    if(change){
      const players=room.players()
      for(const seat of seats)frames.push([seat.id,JSON.stringify({type:'players',players})])
    }
    for(const seat of seats){
      const text=encode(seat)
      if(text){
        frames.push([seat.id,text])
        deliveries[seat.id]++
      }
    }
    const packed=performance.now()
    if(net)for(const [id,text] of frames)net.peers[id].send(text)
    const end=performance.now()
    times.push(end-start)
    input+=parsed-start
    step+=advanced-parsed
    pack+=packed-advanced
    if(net&&frames.length){
      writes.push(end-packed)
      await net.drain(frames.length)
      drains.push(performance.now()-end)
    }
    for(const [,text] of frames)bytes+=Buffer.byteLength(text)
    sent+=frames.length
    shots=Math.max(shots,room.world.shots.length)
    if(t%HZ===0){
      const w=room.world
      for(const h of w.heroes){
        assert.ok(valid(h.p,body(h)-.01)&&h.energy>=0&&h.energy<=100)
        const events=w.queue.filter(e=>e.owner===h.id)
        assert.ok(events.length<=MAX_EVENTS)
        const active=w.shots.filter(s=>s.owner===h.id).concat(events.flatMap(e=>e.packets))
        assert.ok(active.reduce((n,s)=>n+slots(s),0)<=MAX_SHOTS)
      }
    }
  }
}finally{
  if(net)assert.deepEqual(net.close(),{received:sent,bytes})
}
const missed=deliveries.reduce((n,x)=>n+Math.max(0,Math.floor(ticks/SNAPSHOT_TICKS)-x),0)
assert.equal(missed,0)
const round=n=>+n.toFixed(3)
function stats(values){
  values.sort((a,b)=>a-b)
  const at=q=>round(values[Math.ceil(values.length*q)-1])
  return {p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)}
}
globalThis.gc?.()
console.log(JSON.stringify({mode,count,ticks,ws:!!net,missed,ms:stats(times),
  meanMs:{input:round(input/ticks),step:round(step/ticks),pack:round(pack/ticks)},
  ...(net?{sendMs:stats(writes),drainMs:stats(drains)}:{}),
  bytesPerMessage:Math.round(bytes/sent),kBpsPerPlayer:round(bytes/count/ticks*HZ/1000),shots,
  heapDeltaMB:round((process.memoryUsage().heapUsed-before)/1e6)}))
