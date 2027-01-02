import {HZ,type Input} from './abilities.ts'
import {distance,travel,type Point} from './map.ts'
import {guise} from './giant.ts'
import {pathOf,type Shot} from './flight.ts'
import {create,labState,step,type Effect,type Hero,type World} from './world.ts'
import {unpackShots,type Lesson,type Loadout,type Player,type Sent,type Snapshot,type WireSnapshot} from './room.ts'

// The player's side of a network match. Own hero and own rounds run ahead on
// unconfirmed input, everyone else is shown a little in the past.
export const DELAY=6
const MS=1000/HZ
const predicted=['shot','dash','jump','split']
type Stamped={snap:Snapshot,others:Map<number,number[]>}

export class Remote{
  me:number
  players:Player[]=[]
  seq=0
  pending:Sent[]=[]
  mini:World
  history:Stamped[]=[]
  clock=-Infinity
  offset:Point={x:0,y:0}
  local:Effect[]=[]
  due:{t:number,effect:Effect}[]=[]
  corrections=0
  gear=0
  // The program that won over the player last, if its author shows it.
  lesson?:Lesson
  supplies:Pick<World,'crates'|'gems'>={crates:[],gems:[]}
  constructor(me:number,loadout:Loadout,gear=0){
    this.me=me
    // A world with one hero runs the very same rules as the server.
    this.mini={...create(),crates:[],gems:[]}
    this.mini.heroes=[this.mini.heroes[0]]
    this.equip(loadout,gear)
  }
  equip(loadout:Loadout,gear=this.gear+1){
    this.mini.shots=[];this.mini.queue=[]
    // Steps made with the old weapon must not be replayed with the new one.
    this.pending=[]
    this.gear=gear
    if('program' in loadout)this.mini.codes={0:labState(loadout.program)}
    else{
      delete this.mini.codes
      this.mini.heroes[0].kit=loadout.kit
    }
  }
  // On screen the player is always hero 0. The bot from seat 0 takes the freed number.
  swap=(id:number)=>id===this.me?0:id===0?this.me:id

  advance(input:Input){
    const {mini}=this
    // Only the server decides where a hero returns.
    if(mini.heroes[0].dead){mini.effects=[];return}
    step(mini,{0:input})
  }
  tick(input:Input):Sent{
    const sent={...input,seq:++this.seq}
    this.pending.push(sent)
    // Without answers for five seconds there is nothing left to replay.
    if(this.pending.length>HZ*5)this.pending.shift()
    this.advance(input)
    this.local.push(...this.mini.effects.filter(e=>predicted.includes(e.kind)))
    return sent
  }
  receive(packet:WireSnapshot,now:number){
    if(this.history.length&&packet.t<=this.history[this.history.length-1].snap.t)return
    // Large broadcasts share one public list. Prediction always uses me and own.
    const shots=Array.isArray(packet.shots)?packet.shots:unpackShots(packet.shots).filter(s=>s.owner!==this.me)
    const snap={...packet,shots}
    if(snap.supplies)this.supplies=snap.supplies
    if(snap.stock){
      const {crates,gems}=this.supplies
      this.supplies={
        crates:snap.stock.crates.map(([hp,wait,loot],i)=>({...crates[i],hp,wait,loot})),
        gems:snap.stock.gems.map((wait,i)=>({...gems[i],wait}))
      }
    }
    if(snap.lesson!==undefined)this.lesson=snap.lesson??undefined
    // A state of the old weapon still holds its rounds, and the new one would control them.
    if(snap.gear===this.gear)this.reconcile(snap)
    this.remember(snap,now)
  }
  reconcile(snap:Snapshot){
    const {mini,swap}=this,me=mini.heroes[0],before=me.p,alive=!me.dead
    this.pending=this.pending.filter(p=>p.seq>snap.ack)
    mini.heroes=[{...snap.me,id:0,kit:me.kit,killer:swap(snap.me.killer)}]
    const {poison}=snap.me
    if(poison)mini.heroes[0].poison=poison.map(([id,left])=>[swap(id),left])
    if(snap.me.grudge!==undefined)mini.heroes[0].grudge=swap(snap.me.grudge)
    mini.tick=snap.t
    // The full private rounds carry fractional charges and the last stop or launch.
    mini.shots=structuredClone(snap.own).map(s=>({...s,owner:0}))
    mini.queue=snap.queue.map(e=>({...e,owner:0}))
    // Own rounds break crates and crystals refill energy without waiting for the server.
    mini.crates=structuredClone(this.supplies.crates)
    mini.gems=structuredClone(this.supplies.gems)
    if(mini.codes&&snap.code){
      // Known fields only, the program itself never comes from the host.
      const {down,spaceDown,extraDown,error,notice,blocked,spent,used}=snap.code
      Object.assign(mini.codes[0],{down,spaceDown,extraDown,error,notice,blocked,spent,used})
    }
    for(const input of this.pending)this.advance(input)
    const after=mini.heroes[0].p,gap=distance(before,after)
    if(gap>.01)this.corrections++
    // Hide a small correction over a few frames, show a respawn at once.
    if(alive&&!mini.heroes[0].dead&&gap<130)this.offset={x:this.offset.x+before.x-after.x,y:this.offset.y+before.y-after.y}
    else this.offset={x:0,y:0}
  }
  remember(snap:Snapshot,now:number){
    const {swap}=this
    this.history.push({snap,others:new Map(snap.others.map(row=>[row[0],row]))})
    if(this.history.length>60)this.history.shift()
    // The fastest packet shows the server clock best. Forget it slowly.
    this.clock=Math.max(this.clock-.05,snap.t*MS-now)
    // A round that splits in its target names it as the source. The client cannot foresee that.
    for(const effect of snap.effects)if(effect.id!==this.me||!predicted.includes(effect.kind)||effect.source!==undefined)
      this.due.push({t:snap.t,effect:{...effect,id:swap(effect.id),...(effect.source===undefined?{}:{source:swap(effect.source)}),
        ...(effect.parts?{parts:effect.parts.map(([id,n])=>[swap(id),n] as [number,number])}:{})}})
  }
  effects(now:number){
    const time=(now+this.clock)/MS-DELAY
    const ready=[...this.local,...this.due.filter(d=>d.t<=time).map(d=>d.effect)]
    this.local=[]
    this.due=this.due.filter(d=>d.t>time)
    return ready
  }
  settle(dt:number){
    const keep=Math.exp(-dt*14)
    this.offset={x:this.offset.x*keep,y:this.offset.y*keep}
  }
  view(now:number):World|undefined{
    const {history,mini,swap}=this,last=history[history.length-1]
    if(!last)return
    const time=Math.min((now+this.clock)/MS-DELAY,last.snap.t)
    const a=[...history].reverse().find(h=>h.snap.t<=time)??history[0],b=history[history.indexOf(a)+1]??a
    const f=b===a?0:Math.max(0,Math.min(1,(time-a.snap.t)/(b.snap.t-a.snap.t)))
    const me=mini.heroes[0],move=(p:Point)=>({x:p.x+this.offset.x,y:p.y+this.offset.y})
    const heroes:Hero[]=[{...me,p:move(me.p),prev:move(me.prev)}]
    for(const [id,from] of a.others){
      const to=b.others.get(id)??from,player=this.players.find(p=>p.id===id)
      // A respawn is a jump, not a run across the map.
      const jump=Math.hypot(to[1]-from[1],to[2]-from[2])>120||from[7]&&!to[7]
      const g=jump?Number(f>=1):f,turn=Math.atan2(Math.sin(to[3]-from[3]),Math.cos(to[3]-from[3]))
      const p={x:from[1]+(to[1]-from[1])*g,y:from[2]+(to[2]-from[2])*g}
      const [,,,,hp,score,kills,dead,shield,flash,mark=0,streak]=f<1?from:to
      heroes.push({...me,id:swap(id),...(player?.giant&&{giant:[]}),kit:player?.giant?guise(hp):player?.kit??me.kit,p,prev:p,aim:from[3]+turn*g,hp,score,kills,dead,shield,flash,error:'',killer:-1,
        slow:mark%100?[mark%100,1]:undefined,poison:mark>=100?[[-1,1]]:undefined,streak,grudge:undefined})
    }
    const ahead=Math.max(0,Math.min(DELAY,time-a.snap.t))
    const shots=a.snap.shots.map(raw=>{
      const s={...raw,owner:swap(raw.owner!),turn:0,life:raw.life!-Math.floor(ahead)} as Shot,speed=s.speed??0
      // Look ahead by the same rules, or a round would enter the wall before it bounces.
      if(ahead&&speed){
        const flying={...s,speed:speed*ahead}
        s.p=pathOf(flying).at(-1)!.b
        s.aim=flying.aim
      }
      if(speed)s.prev=travel(s.p,s.aim+Math.PI,speed,s.radius)
      return s
    }).filter(s=>s.life>0)
    const {zone,control}=last.snap,{crates,gems}=this.supplies
    return {mode:'free',range:false,tick:Math.floor(time),heroes:heroes.sort((x,y)=>x.id-y.id),shots:[...shots,...mini.shots],
      queue:mini.queue,zone,crates,gems,effects:[],control:control<0?control:swap(control),...(mini.codes?{codes:mini.codes}:{})}
  }
}
