import {HZ,kits,type Kit} from './abilities.ts'
import {along,R,valid,type Point} from './map.ts'
import type {Hero,World} from './world.ts'

// The boss of the free battle. He is a hero like any other, with the same energy, rounds
// and limits. Only his body, his health and the way he is paid for are different, so every
// weapon and every command of the Lab works on him without a word about bosses.
export const GIANT='Громила'
export const GIANT_R=56,GIANT_HP=2000,GIANT_PRIZE=1000
// Steps before the first visit, between two visits, and how long the place is shown before.
export const GIANT_FIRST=HZ*75,GIANT_REST=HZ*120,ARRIVAL=HZ*5
export const size=(h:Pick<Hero,'giant'>)=>h.giant?GIANT_R:R
export const health=(h:Pick<Hero,'giant'>)=>h.giant?GIANT_HP:100
// A push moves him a quarter of the way, or one funnel would carry him around the map.
export const weight=(h:Pick<Hero,'giant'>)=>h.giant?.25:1

// Every third of his health brings another kit. All of them pass the check of the workshop.
const heavy:Kit={...kits[0],direction:'stay',action:'pulse',origin:'start',wait:30,cooldown:60}
export const guises:Kit[]=[
  {...heavy,name:'Веер',count:7,spread:90,power:56,speed:12,radius:12,force:32},
  {...heavy,name:'Карусель',layout:'ring',count:9,power:54,speed:10,radius:10,curve:60,action:'copy',wait:24},
  {...heavy,name:'Кометы',count:3,spread:50,power:60,speed:14,radius:13,blast:true,force:48},
]
export const guise=(hp:number)=>guises[hp>GIANT_HP*2/3?0:hp>GIANT_HP/3?1:2]

// The closest wide place to the zone, so there is somebody to meet him.
export function landing(w:World):Point{
  for(let d=0;d<900;d+=60)for(let i=0;i<(d?12:1);i++){
    const p=along(w.zone,i*Math.PI/6,d)
    if(valid(p,GIANT_R+8))return p
  }
  return {x:42,y:-12}
}

type Wounds=NonNullable<Hero['giant']>
export function wound(wounds:Wounds,hits:Map<number,number>):Wounds{
  const sum=new Map(wounds)
  for(const [id,n] of hits)sum.set(id,(sum.get(id)??0)+n)
  return [...sum].sort(([a],[b])=>a-b)
}
// The prize is shared by damage, whoever struck the last blow.
export function shares(wounds:Wounds):Wounds{
  const total=wounds.reduce((n,[,amount])=>n+amount,0)
  return wounds.map(([id,amount]):[number,number]=>[id,Math.round(GIANT_PRIZE*amount/total)]).filter(([,n])=>n>0)
}
