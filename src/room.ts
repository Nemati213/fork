import {HZ,idle,kits,validInput,validKit,type Input,type Kit} from './abilities.ts'
import {along,type Point} from './map.ts'
import {readProgram,type LabState,type Program} from './lab.ts'
import type {Shot} from './flight.ts'
import {WANTED} from './arena.ts'
import {bots,create,labState,step,summon,type Effect,type Hero,type World} from './world.ts'

// The authoritative match. It knows nothing about sockets or real time, so tests
// can drive it with a virtual clock.
export const SEATS=8,SNAPSHOT_TICKS=2,HOLD_SEAT=HZ*60,MAX_QUEUE=6
export type Sent=Input & {seq:number}
// open lets the players this program has beaten read it.
export type Lesson={id:number,title:string,program:Program}
export type Loadout={kit:Kit}|{program:Program,title:string,open?:boolean}
// A held seat of a disconnected player is driven by a bot and shown as one.
export type Player={id:number,name:string,kit:Kit,title:string,human:boolean,giant?:true}
export type Snapshot={
  t:number,ack:number,me:Omit<Hero,'kit'>,code?:Pick<LabState,'down'|'spaceDown'|'extraDown'|'error'|'notice'|'blocked'|'spent'|'used'>,
  own:Shot[],queue:World['queue'],others:number[][],shots:Partial<Shot>[],zone:Point,control:number,
  // Supplies change rarely. They are sent when they do and with the first snapshot.
  supplies?:Pick<World,'crates'|'gems'>,effects:Effect[],
  // The number of the weapon this state was made with, as the client counts them.
  gear:number,
  // Sent once after a death, null when the winner keeps his program to himself.
  lesson?:Lesson|null
}
// Public rounds only. Coordinates already have one decimal place and all
// speeds are whole units per second. Keep angles at full precision.
const STRIDE=20
type Extra=[number,Shot['field'],number?,number?,Shot['push']?]
export function packShots(shots:ReturnType<Room['frame']>['shots']){
  const data=new DataView(new ArrayBuffer(shots.length*STRIDE)),extra:Extra[]=[]
  shots.forEach((s,i)=>{
    const n=i*STRIDE
    data.setInt16(n,Math.round(s.p.x*10))
    data.setInt16(n+2,Math.round(s.p.y*10))
    data.setFloat64(n+4,s.aim)
    data.setUint16(n+12,Math.round(s.speed*HZ))
    data.setUint8(n+14,s.owner)
    data.setUint8(n+15,s.radius)
    data.setUint8(n+16,s.power)
    data.setUint8(n+17,s.life)
    data.setUint8(n+18,s.bounces)
    data.setUint8(n+19,Number(s.blast))
    if(s.field||s.born!==undefined||s.nextShot!==undefined||s.push)extra.push([i,s.field,s.born,s.nextShot,s.push])
  })
  return {bytes:data.buffer,extra}
}
type PackedShots={data:string,extra:Extra[]}
export function unpackShots({data,extra}:PackedShots){
  const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0)),view=new DataView(bytes.buffer)
  const shots:Partial<Shot>[]=[]
  for(let n=0;n<bytes.length;n+=STRIDE){
    shots.push({p:{x:view.getInt16(n)/10,y:view.getInt16(n+2)/10},aim:view.getFloat64(n+4),
      speed:view.getUint16(n+12)/HZ,owner:view.getUint8(n+14),radius:view.getUint8(n+15),
      power:view.getUint8(n+16),life:view.getUint8(n+17),bounces:view.getUint8(n+18),blast:!!view.getUint8(n+19)})
  }
  for(const [i,field,born,nextShot,push] of extra){
    Object.assign(shots[i],{field:field??undefined,born:born??undefined,nextShot:nextShot??undefined,push:push??undefined})
  }
  return shots
}
// The slow in percent, plus 100 for a poisoned hero. Most rows need neither.
// A hero with a price on his head adds the number of his victories.
const marks=(h:Hero)=>{
  const mark=(h.slow?.[0]??0)+(h.poison?100:0),streak=h.streak??0
  return streak>=WANTED?[mark,streak]:mark?[mark]:[]
}
export type WireSnapshot=Omit<Snapshot,'shots'>&{
  shots:Partial<Shot>[]|PackedShots,stock?:{crates:[number,number,boolean][],gems:number[]}
}

type Seat={
  id:number,name:string,token:string,queue:Sent[],newest:number,ack:number,last:Input,
  online:boolean,left:number,loadout:Loadout,crowded:number,effects:Effect[],stocked:string,starved:number,
  gear:number,lesson?:Lesson|null
}
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)

export function readInput(raw:unknown):Sent|undefined{
  if(!plain(raw)||!Number.isSafeInteger(raw.seq)||(raw.seq as number)<1)return
  const {seq,x,y,aim,fire,dash,extra,cursor,cancelHeld}=raw as Sent
  const input:Sent={seq,x,y,aim,fire,dash}
  // A huge angle is valid for the simulation but not for rounding and JSON.
  if(!validInput(input)||Math.abs(aim)>1000)return
  if(cursor!==undefined){
    if(!plain(cursor)||![cursor.x,cursor.y].every(v=>Number.isFinite(v)&&Math.abs(v)<1e5))return
    input.cursor={x:cursor.x,y:cursor.y}
  }
  if(extra===true)input.extra=true
  if(cancelHeld===true)input.cancelHeld=true
  return input
}
export function readLoadout(raw:unknown):Loadout|string{
  if(plain(raw)&&raw.program!==undefined){
    const program=readProgram(raw.program)
    return typeof program==='string'?program:{program,title:cleanName(raw.title,'Свой код'),...(raw.open===true&&{open:true})}
  }
  // Rebuild the kit, so unknown fields never travel to other players.
  if(plain(raw)&&validKit(raw.kit as Kit)){
    const kit=Object.fromEntries(Object.keys(kits[0]).map(key=>[key,(raw.kit as Record<string,unknown>)[key]]))
    return {kit:structuredClone(kit) as Kit}
  }
  return 'Недопустимая сборка'
}
// A new title is the same weapon.
const same=(a:Loadout,b:Loadout)=>JSON.stringify({...a,title:''})===JSON.stringify({...b,title:''})
export function cleanName(raw:unknown,fallback:string){
  const name=typeof raw==='string'?raw.normalize().replace(/[\p{C}\s]+/gu,' ').trim().slice(0,16).trim():''
  return name||fallback
}

export class Room{
  world:World
  capacity:number
  seats=new Map<number,Seat>()
  changed=true

  constructor(size?:16|32){
    this.world={...summon(create(undefined,'free',size)),codes:{}}
    this.capacity=size??SEATS
  }

  join(name:unknown,loadout:Loadout,token:string,returning?:unknown,gear=0):Seat|undefined{
    let seat=typeof returning==='string'?[...this.seats.values()].find(s=>s.token===returning):undefined
    if(!seat){
      const id=this.world.heroes.filter(h=>!h.giant).map(h=>h.id).sort((a,b)=>a-b).find(id=>!this.seats.has(id))
      if(id===undefined||this.seats.size>=this.capacity)return
      seat={id,name:'',token,queue:[],newest:0,ack:0,last:idle,online:true,left:0,loadout,crowded:0,effects:[],stocked:'',starved:0,gear}
      this.seats.set(id,seat)
      const h=this.hero(id)
      // A player starts from zero, the bot's score does not carry over.
      h.score=h.kills=0
      delete h.streak
      delete h.grudge
      // Nobody has a score to settle with a newcomer.
      for(const o of this.world.heroes){
        if(o.grudge===id)delete o.grudge
        // The bot's part of the work on the boss is not his either.
        if(o.giant)o.giant=o.giant.filter(([from])=>from!==id)
      }
      // The next step respawns the hero with full health and protection, not in the bot's last fight.
      h.dead=1
    }
    // A new connection counts its inputs from one again.
    Object.assign(seat,{online:true,queue:[],newest:0,ack:0,last:idle,effects:[],stocked:'',starved:0})
    seat.name=cleanName(name,'Игрок '+(seat.id+1))
    // The same weapon after a lost connection keeps the objects that were paid for.
    if(returning!==undefined&&seat.loadout!==loadout&&same(seat.loadout,loadout)){
      seat.loadout=loadout
      seat.gear=gear
      this.changed=true
    }else this.equip(seat,loadout,gear)
    return seat
  }
  equip(seat:Seat,loadout:Loadout,gear=seat.gear+1){
    const {id}=seat,w=this.world
    seat.loadout=loadout
    seat.gear=gear
    // Waiting steps were made for the old weapon.
    seat.queue=[]
    seat.last={...idle,aim:seat.last.aim}
    // The old weapon leaves nothing behind that the new one would control.
    w.shots=w.shots.filter(s=>s.owner!==id)
    w.queue=w.queue.filter(e=>e.owner!==id)
    if('program' in loadout)w.codes![id]=labState(loadout.program)
    else{
      delete w.codes![id]
      this.hero(id).kit=loadout.kit
    }
    this.changed=true
  }
  // The same weapon again, after a refused one for example, keeps the rounds that were paid for.
  change(seat:Seat,loadout:Loadout,gear:number){
    if(!same(seat.loadout,loadout)){this.equip(seat,loadout,gear);return}
    seat.loadout=loadout
    seat.gear=gear
    this.changed=true
  }
  leave(seat:Seat){
    seat.online=false
    seat.left=this.world.tick
    seat.queue=[]
    this.changed=true
  }
  hero(id:number){return this.world.heroes.find(h=>h.id===id)!}

  // Old and repeated numbers are ignored, so a resent packet cannot act twice.
  receive(seat:Seat,raws:unknown){
    if(!Array.isArray(raws))return
    for(const raw of raws.slice(0,30)){
      const input=readInput(raw)
      if(!input||input.seq<=seat.newest)continue
      seat.newest=input.seq
      seat.queue.push(input)
      if(seat.queue.length>MAX_QUEUE)this.fold(seat)
    }
  }
  // Merge two inputs into one step. Extra packets never buy extra movement.
  // Prefer a pair with equal buttons, so a release and a new press both survive.
  fold(seat:Seat){
    const q=seat.queue,i=Math.max(0,q.findIndex((a,i)=>i+1<q.length&&a.fire===q[i+1].fire&&a.dash===q[i+1].dash&&a.extra===q[i+1].extra))
    const [a,b]=[q[i],q[i+1]]
    q.splice(i,2,{...b,fire:a.fire||b.fire,dash:a.dash||b.dash,...(a.extra&&{extra:true}),...(a.cancelHeld||b.cancelHeld?{cancelHeld:true}:{})})
  }
  next(seat:Seat):Input{
    // A queue that never empties is only added delay. Shorten it slowly.
    seat.crowded=seat.queue.length>2?seat.crowded+1:0
    if(seat.crowded>HZ){this.fold(seat);seat.crowded=0}
    const input=seat.queue.shift()
    // Bridge a short gap with the last movement. A kit must not start a new paid volley
    // by itself, a program keeps its button so that no false release happens. A silent
    // player stops walking. The buttons stay as they were, or the first packet after
    // the gap would look like a new press and cost energy again.
    if(!input){
      const held={...seat.last,fire:'program' in seat.loadout&&seat.last.fire}
      return ++seat.starved>HZ/2?{...held,x:0,y:0}:held
    }
    seat.starved=0
    const {seq,...rest}=input
    seat.ack=seq
    seat.last={...rest,cancelHeld:undefined}
    return rest
  }
  tick(){
    const w=this.world,inputs=bots(w,true,this.seats)
    for(const [id,code] of Object.entries(w.codes!)){
      const i=inputs[+id]
      if(code&&i)i.cursor=along(this.hero(+id).p,i.aim,300)
    }
    for(const seat of [...this.seats.values()]){
      if(seat.online)inputs[seat.id]=this.next(seat)
      else if(w.tick-seat.left>HOLD_SEAT){
        this.seats.delete(seat.id)
        this.equip(seat,{kit:kits[seat.id%kits.length]})
      }
    }
    step(w,inputs)
    for(const {kind,id,source} of w.effects){
      const seat=kind==='burst'&&this.seats.get(id),load=this.seats.get(source!)?.loadout
      // Nobody else gets the program, and it stays the one that won, whatever its author takes next.
      if(seat)seat.lesson=load&&'program' in load&&load.open?{id:source!,title:load.title,program:load.program}:null
    }
    for(const seat of this.seats.values())if(seat.online){
      seat.effects.push(...w.effects)
      // A stalled connection takes no snapshots. Old sparks are not worth keeping.
      if(seat.effects.length>200)seat.effects.splice(0,seat.effects.length-200)
    }
  }
  players():Player[]{
    return this.world.heroes.map(h=>{
      const seat=this.seats.get(h.id),load=seat?.loadout
      return {id:h.id,name:seat?.name??'',kit:h.kit,title:load&&'title' in load?load.title:h.kit.name,human:!!seat?.online,...(h.giant&&{giant:true as const})}
    }).sort((a,b)=>a.id-b.id)
  }
  // Build the public view once per broadcast, including the supply change key.
  frame(){
    const w=this.world,tenth=(n:number)=>Math.round(n*10)/10
    const stock=w.crates.map(c=>[c.hp,!!c.wait,c.loot]).concat(w.gems.map(g=>[!!g.wait])).join()
    const heroes=w.heroes.map(h=>[h.id,tenth(h.p.x),tenth(h.p.y),Math.round(h.aim*1000)/1000,h.hp,h.score,h.kills,h.dead,h.shield,h.flash,...marks(h)])
    const shots=w.shots.map(({owner,p,aim,speed,radius,power,life,bounces,blast,field,born,nextShot,push})=>({
      owner,p:{x:tenth(p.x),y:tenth(p.y)},aim,speed,radius,power,life,bounces,blast,field,born,nextShot,push}))
    return {stock,heroes,shots}
  }
  snapshot(seat:Seat,frame=this.frame()):Snapshot{
    const {heroes,shots,stock}=frame
    return {...this.privateSnapshot(seat,stock),others:heroes.filter(row=>row[0]!==seat.id),shots:shots.filter(s=>s.owner!==seat.id)}
  }
  privateSnapshot(seat:Seat,stock:string){
    const w=this.world,{id}=seat,{kit:_,...me}=this.hero(id),code=w.codes![id]
    const {effects,lesson,gear}=seat
    seat.effects=[]
    seat.lesson=undefined
    const fresh=stock!==seat.stocked
    seat.stocked=stock
    return {
      t:w.tick,ack:seat.ack,me,queue:w.queue.filter(e=>e.owner===id),own:w.shots.filter(s=>s.owner===id),effects,
      ...(code?{code:{down:code.down,spaceDown:code.spaceDown,extraDown:code.extraDown,error:code.error,notice:code.notice,blocked:code.blocked,spent:code.spent,used:code.used}}:{}),
      zone:w.zone,control:w.control,gear,...(lesson===undefined?{}:{lesson}),...(fresh?{supplies:{crates:w.crates,gems:w.gems}}:{})
    }
  }
}
