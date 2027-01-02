import { along, obstruction, travel, type Point } from './map.ts'
import {SHOT_LIFE,SPLIT_AT,type Packet} from './abilities.ts'
import type {LabKey} from './lab.ts'

export {SHOT_LIFE}
export const SHOT_SPEED=18, BULLET=8
export type Shot=Packet & {
  owner:number,p:Point,life:number,prev?:Point,handle?:string,turned?:number,steered?:[tick:number,degrees:number],
  born?:number,stopLife?:number,originKey?:LabKey,scans?:number,sensor?:{radius:number,target?:Point},nextShot?:number,
  charge?:number,chargedAt?:number,
  field?:{radius:number,mode:'absorb'|'reflect',line:number},push?:{reach:number,force:number},pushed?:number,echo?:number,
  // The hero this fragment has already passed through.
  skip?:number
}
export function satellite(p:Point,side:number,tick:number){
  return travel(p,tick*.045+side*Math.PI,64,10)
}
export function spawn(packet:Packet,p:Point,owner:number,tick:number):Shot{
  const origin=packet.orbit!==undefined?satellite(p,packet.orbit,tick):
    packet.side?travel(p,packet.aim+Math.sign(packet.side)*Math.PI/2,Math.abs(packet.side),packet.radius):p
  return {...packet,p:origin,owner,life:SHOT_LIFE}
}
export type Segment={a:Point,b:Point,from:number,to:number,wall:boolean}
export function pathOf(s:Shot,from=0):Segment[]{
  if(from===1)return [{a:s.p,b:s.p,from,to:1,wall:false}]
  const parts:Segment[]=[]
  const speed=s.speed??SHOT_SPEED,radius=s.radius??BULLET
  let a=s.p
  s.aim+=s.turn||0
  // Each reflection uses the remaining fraction of this tick. A tiny inset
  // avoids a second zero-time contact with the same face.
  while(from<1){
    const end=along(a,s.aim,speed*(1-from))
    const t=obstruction(a,end,radius)
    const wall=t!==Infinity
    const to=wall?from+t*(1-from):1
    const b=wall?along(a,s.aim,Math.max(0,(to-from)*speed-.001)):end
    parts.push({a,b,from,to,wall})
    if(!wall||!s.bounces)break
    s.bounces--
    const probe=along(b,s.aim,.1)
    const x=obstruction(b,{x:probe.x,y:b.y},radius)!==Infinity
    const y=obstruction(b,{x:b.x,y:probe.y},radius)!==Infinity
    s.aim=x===y?s.aim+Math.PI:x?Math.PI-s.aim:-s.aim
    if(to===1)parts[parts.length-1].wall=false
    a=b;from=to
  }
  return parts
}
export function finishStep(s:Shot,part:Segment):Shot[]{
  s.prev=part.a;s.p=part.b
  if(part.wall||--s.life<=0)return []
  if(!s.split||s.life!==SHOT_LIFE-SPLIT_AT)return [s]
  const half=Math.floor(s.power/2)
  return [-1,1].map(side=>({...s,split:false,aim:s.aim+side*.24,radius:Math.max(4,s.radius-2),
    power:side<0?half:s.power-half}))
}

// Trace only static walls. Moving targets can interrupt the path in play.
export function traceShot(seed:Shot){
  const paths:Point[][]=[]
  const work=[seed]
  while(work.length){
    const s=work.pop()!,points=[s.p]
    while(s.life>0){
      const parts=pathOf(s)
      for(const part of parts)points.push(part.b)
      const next=finishStep(s,parts[parts.length-1])
      if(next.length===1)continue
      work.push(...next);break
    }
    paths.push(points)
  }
  return paths
}
