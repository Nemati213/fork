import {MAX_SHOTS,slots} from './abilities.ts'
import {along,angle,contact,obstruction,R,type Point} from './map.ts'
import type {Shot} from './flight.ts'
import type {World} from './world.ts'
import type {LabState} from './lab.ts'

type Motion={s:Shot,end:Point,until:number}

// Lab rounds and field emitters travel in straight segments within a tick.
// Clip contacts at the first wall or body, including a moving target.
function motion(w:World,s:Shot,old:boolean):Motion{
  const end=along(s.p,s.aim,s.speed)
  let until=obstruction(s.p,end,s.radius)
  for(const h of w.heroes){
    if(h.id===s.owner||h.dead||h.shield)continue
    until=Math.min(until,contact(s.p,end,old?h.prev:h.p,h.p,s.radius+R))
  }
  return {s,end,until}
}
function at({s,end}:Motion,t:number){
  return {x:s.p.x+(end.x-s.p.x)*t,y:s.p.y+(end.y-s.p.y)*t}
}

// Resolve contacts in time order. Absorbed rounds and depleted fields have
// zero power until the shared impacts pass removes them. Reflected rounds use
// only the remaining fraction of this step, with their new owner.
export function resolveFields(w:World,lab:LabState,oldCount:number){
  if(!w.shots.some(s=>s.field))return
  const fields:Motion[]=[],incoming:Motion[]=[]
  let used=0
  for(const [i,s] of w.shots.entries()){
    if(s.owner===0){
      used+=slots(s)
      if(s.field)fields.push(motion(w,s,i<oldCount))
    }else incoming.push(motion(w,s,i<oldCount))
  }
  for(const e of w.queue)if(e.owner===0)for(const p of e.packets)used+=slots(p)
  const contacts:{field:Motion,round:Motion,t:number}[]=[]
  for(const field of fields)for(const round of incoming){
    const t=contact(round.s.p,round.end,field.s.p,field.end,field.s.field!.radius+round.s.radius)
    if(t<round.until&&t<field.until)contacts.push({field,round,t})
  }
  const reflected=new Map<Shot,number>()
  for(const {field,round,t} of contacts.sort((a,b)=>a.t-b.t)){
    const emitter=field.s,bullet=round.s
    if(!bullet.power||!emitter.power||bullet.owner===emitter.owner)continue
    const center=at(field,t),point=at(round,t)
    if(obstruction(center,point,0)!==Infinity)continue
    const {mode,line}=emitter.field!
    const price=bullet.power+(mode==='reflect'?2:0)
    if(emitter.power<price){
      lab.error='Строка '+line+' · для защиты нужно '+price+' энергии, осталось '+emitter.power
      continue
    }
    const releasesSlot=emitter.power===price
    if(mode==='reflect'&&used+slots(bullet)-Number(releasesSlot)>MAX_SHOTS){
      lab.error='Строка '+line+' · нет места для отражённого снаряда'
      continue
    }
    emitter.power-=price
    if(releasesSlot)used--
    lab.blocked+=bullet.power
    if(mode==='reflect'){
      const normal=angle(center,point)
      bullet.aim=2*normal+Math.PI-bullet.aim
      bullet.p=point
      bullet.owner=emitter.owner
      reflected.set(bullet,t)
      used+=slots(bullet)
      lab.notice='Отражено · −'+price+' энергии щита'
    }else{
      bullet.power=0
      lab.notice='Поглощено · −'+price+' энергии поля'
    }
    w.effects.push({kind:'block',id:emitter.owner,p:point})
  }
  return reflected
}
