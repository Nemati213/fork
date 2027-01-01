import {MAX_SHOTS,slots} from './abilities.ts'
import {CRATE_RADIUS} from './arena.ts'
import {angle,contact,obstruction,type Point} from './map.ts'
import {size} from './giant.ts'
import {pathOf,type Segment,type Shot} from './flight.ts'
import type {World} from './world.ts'
import {calm,type LabState} from './lab.ts'

type Leg=Segment & {bounces:number}
type Motion={s:Shot,legs:Leg[],until:number,gone?:boolean}
// The fourth mirror swallows a round, or two touching shields would play with it forever.
const MAX_ECHO=3
const mix=(a:Point,b:Point,t:number)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})

// A round can curve and bounce, so its step is a chain of straight legs.
// It ends at the first body, crate or final wall.
function motion(w:World,s:Shot,old:boolean,start=0):Motion{
  const legs=pathOf({...s},start).map((leg,i)=>({...leg,bounces:s.bounces-i}))
  const last=legs[legs.length-1],radius=s.radius
  let until=last.wall?last.to:Infinity
  for(const {a,b,from,to} of legs){
    const meet=(c:Point,d:Point,r:number)=>{
      const t=contact(a,b,c,d,radius+r)
      // A leg may have no length right after a bounce, and 0 * Infinity is not a time.
      if(t!==Infinity)until=Math.min(until,from+(to-from)*t)
    }
    for(const h of w.heroes){
      if(h.id===s.owner||h.id===s.skip||h.dead||h.shield)continue
      meet(old?mix(h.prev,h.p,from):h.p,old?mix(h.prev,h.p,to):h.p,size(h))
    }
    for(const box of w.crates)if(!box.wait)meet(box,box,CRATE_RADIUS)
  }
  return {s,legs,until}
}
function legAt({legs}:Motion,t:number){
  return legs.find(leg=>t<=leg.to)??legs[legs.length-1]
}
function at(m:Motion,t:number){
  const {a,b,from,to}=legAt(m,t)
  return to>from?mix(a,b,Math.max(0,Math.min(1,(t-from)/(to-from)))):b
}
function meeting(round:Motion,field:Motion,r:number){
  if(round.legs.length===1&&field.legs.length===1){
    const [a]=round.legs,[b]=field.legs
    if(!a.from&&!b.from&&a.to===1&&b.to===1)return contact(a.a,a.b,b.a,b.b,r)
  }
  for(const x of round.legs)for(const y of field.legs){
    const lo=Math.max(x.from,y.from),hi=Math.min(x.to,y.to)
    if(lo>hi)continue
    const part=(leg:Leg,t:number)=>leg.to>leg.from?mix(leg.a,leg.b,(t-leg.from)/(leg.to-leg.from)):leg.b
    const t=contact(part(x,lo),part(x,hi),part(y,lo),part(y,hi),r)
    if(t!==Infinity)return lo+(hi-lo)*t
  }
  return Infinity
}

type Contact={field:Motion,round:Motion,t:number,gap:number,order:number}
// Contacts wait in a binary heap. Every reflection adds hundreds of them when fields
// overlap, so a sorted list would stop a crowded room for seconds. The earliest comes
// first, of equal ones the closer: a round may start its step inside several fields.
const sooner=(a:Contact,b:Contact)=>(a.t-b.t||a.gap-b.gap||a.order-b.order)<0
function put(heap:Contact[],c:Contact){
  let i=heap.length
  while(i){
    const up=i-1>>1
    if(!sooner(c,heap[up]))break
    heap[i]=heap[up]
    i=up
  }
  heap[i]=c
}
function earliest(heap:Contact[]){
  const first=heap[0],last=heap.pop()!
  if(!heap.length)return first
  let i=0
  for(let child=1;child<heap.length;child=2*i+1){
    if(child+1<heap.length&&sooner(heap[child+1],heap[child]))child++
    if(!sooner(heap[child],last))break
    heap[i]=heap[child]
    i=child
  }
  heap[i]=last
  return first
}

// Resolve contacts in time order. Absorbed rounds and depleted fields have
// zero power until the shared impacts pass removes them. Reflected rounds use
// only the remaining fraction of this step, with their new owner.
export function resolveFields(w:World,codes:Record<number,LabState>,oldCount:number){
  if(!w.shots.some(s=>s.field))return
  type Candidate={s:Shot,old:boolean,start?:number,path?:Motion}
  const rounds=w.shots.map((s,i)=>({s,old:i<oldCount})),fields=rounds.filter(m=>m.s.field)
  const used:Record<number,number>={}
  const take=(id:number,n:number)=>{used[id]=(used[id]??0)+n}
  for(const s of w.shots)take(s.owner,slots(s))
  for(const e of w.queue)for(const p of e.packets)take(e.owner,slots(p))
  const contacts:Contact[]=[]
  let order=0
  function meet(a:Candidate,b:Candidate){
    const emitter=a.s,bullet=b.s
    if(bullet.owner===emitter.owner||!emitter.field)return
    // Even around corners neither object travels further than its speed.
    // Only trace paths and test bodies for pairs within that bound.
    const r=emitter.field.radius*calm(emitter.speed)+bullet.radius,reach=r+bullet.speed+emitter.speed+1
    const x=bullet.p.x-emitter.p.x,y=bullet.p.y-emitter.p.y
    const gap=x*x+y*y
    if(gap>reach*reach)return
    const field=a.path??=motion(w,emitter,a.old)
    const round=b.path??=motion(w,bullet,b.old,b.start)
    const t=meeting(round,field,r)
    if(t<round.until&&t<field.until)put(contacts,{field,round,t,gap,order:order++})
  }
  for(const field of fields)for(const round of rounds)meet(field,round)
  const reflected=new Map<Shot,number>()
  while(contacts.length){
    const {field,round,t}=earliest(contacts)
    if(field.gone||round.gone)continue
    const emitter=field.s,bullet=round.s,lab=codes[emitter.owner]
    // An emitter can itself be caught by a hostile field earlier in this step.
    if(!lab||!emitter.field||!bullet.power||!emitter.power||bullet.owner===emitter.owner)continue
    const center=at(field,t),point=at(round,t)
    if(obstruction(center,point,0)!==Infinity)continue
    const {mode:wanted,line}=emitter.field!,mode=(bullet.echo??0)<MAX_ECHO?wanted:'absorb'
    const price=bullet.power+(mode==='reflect'?2:0)
    if(emitter.power<price){
      lab.error='Строка '+line+' · для защиты нужно '+price+' энергии, осталось '+emitter.power
      continue
    }
    const releasesSlot=emitter.power===price
    if(mode==='reflect'&&used[emitter.owner]+slots(bullet)-Number(releasesSlot)>MAX_SHOTS){
      lab.error='Строка '+line+' · нет места для отражённого снаряда'
      continue
    }
    emitter.power-=price
    if(releasesSlot)take(emitter.owner,-1)
    lab.blocked+=bullet.power
    if(mode==='reflect'){
      const normal=angle(center,point),leg=legAt(round,t)
      const course=leg.a.x===leg.b.x&&leg.a.y===leg.b.y?bullet.aim:angle(leg.a,leg.b)
      // The rest of this step goes through pathOf again and adds the curve once more.
      bullet.aim=2*normal+Math.PI-course-(bullet.turn||0)
      bullet.bounces=Math.max(0,leg.bounces)
      bullet.p=point
      bullet.echo=(bullet.echo??0)+1
      take(bullet.owner,-slots(bullet))
      bullet.owner=emitter.owner
      // A returned object is a plain round. Its author's program stays with the author.
      for(const key of ['handle','born','stopLife','charge','chargedAt','originKey','nextShot','sensor','scans','turned','steered','push','pushed','field','skip'] as const)delete bullet[key]
      reflected.set(bullet,t)
      take(bullet.owner,slots(bullet))
      // The old path ends here. Only fields on the way back can catch the round now.
      round.gone=true
      const back={s:bullet,old:w.shots.indexOf(bullet)<oldCount,start:t}
      for(const other of fields)meet(other,back)
      lab.notice='Отражено · −'+price+' энергии щита'
    }else{
      bullet.power=0
      take(bullet.owner,-slots(bullet))
      lab.notice='Поглощено · −'+price+' энергии поля'
    }
    w.effects.push({kind:'block',id:emitter.owner,p:point})
  }
  return reflected
}
