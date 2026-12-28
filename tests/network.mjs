// Shared by the network tests. The two longest of them live in a file of their own,
// because test files run side by side.
import {idle,examples,HZ} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'


export const MS=1000/HZ,kit=examples[0]
export const program=name=>({program:compile(samples.find(([n])=>n===name)[1]),title:name})
export const wire=v=>JSON.parse(JSON.stringify(v))
// A deterministic stand-in for random delay.
export const noise=n=>{const x=Math.sin(n*12.9898)*43758.5453;return x-Math.floor(x)}

// One room and several players on a virtual clock. Messages keep their order, as in TCP.
export function network(players,{rtt=0,jitter=0}={}){
  const room=new Room(),links=players.map((p,i)=>{
    const seat=room.join('П'+i,p.loadout,'token'+i),remote=new Remote(seat.id,wire(p.loadout))
    remote.players=wire(room.players())
    return {seat,remote,play:p.play,up:[],down:[],lastUp:0,lastDown:0,count:0,cut:false,log:[]}
  })
  let n=0
  const delay=l=>rtt/2+jitter*noise(++n+l.count++)
  function frame(tick){
    const now=tick*MS
    for(const l of links){
      if(l.cut)continue
      l.remote.settle(MS/1000)
      const input=l.remote.tick(l.play(tick,l))
      l.lastUp=Math.max(l.lastUp,now+delay(l))
      l.up.push({at:l.lastUp,data:wire([input])})
      l.log.push({...l.remote.mini.heroes[0].p,seq:input.seq})
    }
    for(const l of links)while(l.up[0]?.at<=now){
      const {data,equip}=l.up.shift()
      if(equip)room.equip(l.seat,equip);else room.receive(l.seat,data)
    }
    room.tick()
    if(tick%2===0)for(const l of links){
      if(l.cut)continue
      l.lastDown=Math.max(l.lastDown,now+delay(l))
      l.down.push({at:l.lastDown,data:wire(room.snapshot(l.seat))})
    }
    for(const l of links)while(l.down[0]?.at<=now&&!l.cut)l.remote.receive(l.down.shift().data,now)
  }
  return {room,links,frame,run(from,to){for(let t=from;t<to;t++)frame(t)}}
}
export const quiet=room=>{for(const h of room.world.heroes)if(!room.seats.has(h.id))h.dead=1e7}
export const wander=(t)=>({...idle,x:Math.cos(t/50),y:Math.sin(t/37),aim:t/30})
