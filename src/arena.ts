import {HZ} from './abilities.ts'
import {distance, valid, docks, DOCK_RADIUS, contact, R, X,Y, type Point} from './map.ts'
import type {World,Hero} from './world.ts'

export const CRATE_HP=30, CRATE_RADIUS=26, REFILL=HZ*20
export const KILL_VALUE=100, CRATE_VALUE=25
// Three victories without a death put a price on a head, every next one raises it, up to
// twice the value of a fight. Whoever beats the last hero who beat him gets his due too.
export const WANTED=3, REVENGE=50
export const bounty=(streak=0)=>streak<WANTED?0:50*Math.min(streak-WANTED+1,4)
export type Supply=Point & {hp:number,wait:number,loot:boolean}
export const DEFAULT_HEROES=13
// The boss is not one of those who need a place to return to.
export const crowded=(w:World)=>w.heroes.filter(h=>!h.giant).length>DEFAULT_HEROES
export const camps:Point[]=[
  {x:-130,y:66},{x:177,y:-88},{x:-390,y:-90},{x:118,y:228},
  {x:-960,y:-532},{x:-1290,y:-960},{x:1070,y:-540},{x:1610,y:-975},
  {x:940,y:540},{x:1520,y:1020},{x:-915,y:548},{x:-1290,y:920},{x:155,y:979},
]
const spawnSites=[...camps.slice(4)]
const supplySites:Point[]=[]
function supply(x:number,y:number){supplySites.push({x,y})}
supply(-355,159);supply(257,80);supply(-46,-291)
for(const sx of [-1,1])for(const sy of [-1,1]){
  supply(574*sx,485*sy)
  supply(892*sx,285*sy)
  supply(1420*sx,252*sy)
  supply(1440*sx,635*sy)
  supply(1730*sx,980*sy)
  supply(1070*sx,1005*sy)
  supply(246*sx,1090*sy)
  supply(1680*sx,1300*sy)
  for(const [x,y] of [[420,500],[1020,240],[1380,550],[420,910],[920,890],[1730,440],[80,1180]]){
    const p={x:x*sx,y:y*sy}
    if(valid(p,R+10))spawnSites.push(p)
  }
}
// Reuse the outer sites without changing the order of the respawn lottery.
camps.push(...spawnSites.slice(DEFAULT_HEROES-4))

export function supplies():Supply[]{
  return supplySites.map(p=>({...p,hp:CRATE_HP,wait:0,loot:false}))
}

export function crystals(){
  const gems:World['gems']=[]
  for(const [x,y] of [[-386,102],[-210,-70],[238,164],[-95,286],[21,-230],[-644,-144],[515,301],[435,-180],[-660,280],[53,219]]){
    gems.push({x,y,wait:0})
  }
  for(let i=0;i<320;i++){
    const p={x:Math.sin(i*134.4)*(X-60),y:Math.sin(i*38.9)*(Y-64),wait:0}
    if(valid(p,42)&&Math.hypot(p.x,p.y)>560 && gems.every(g=>distance(g,p)>144)
      &&supplySites.every(s=>distance(p,s)>80)&&docks.every(s=>distance(p,s)>120))gems.push(p)
  }
  return gems
}

// Prefer a clear exit near the last encounter. Rotate ties deterministically.
export function spawnNear(w:World,h:Hero){
  let pick=spawnSites[0],best=-Infinity
  const full=crowded(w)
  for(let i=0;i<spawnSites.length;i++){
    const p=spawnSites[(i+h.id+w.tick)%spawnSites.length]
    let gap=Infinity
    for(const o of w.heroes)if(o!==h&&!o.dead)gap=Math.min(gap,distance(o.p,p))
    if(full&&gap<2*R)continue
    const quality=Math.min(540,gap)-Math.abs(distance(h.p,p)-570)*.24
    if(quality>best){pick=p;best=quality}
  }
  return {...pick}
}

// First contact wins a contested pickup, with a stable tie break by hero id.
export function collector(w:World,p:Point,r:number,canTake:(h:Hero)=>boolean){
  let at=Infinity,best:Hero|undefined
  for(const h of w.heroes){
    if(h.dead||Math.abs(h.p.x-p.x)>r+240||Math.abs(h.p.y-p.y)>r+240||h.giant||!canTake(h))continue
    const t=contact(h.prev,h.p,p,p,r)
    if(t<at){best=h;at=t}
  }
  return best
}

export function updateSupplies(w:World){
  for(const box of w.crates){
    if(!box.wait)continue
    if(!--box.wait){
      box.loot=false;box.hp=CRATE_HP
      continue
    }
    if(!box.loot)continue
    const h=collector(w,box,R+16,o=>o.hp<100||o.energy<99)
    if(h){
      box.loot=false
      const amount=Math.min(100-h.hp,30)
      h.hp+=amount
      h.energy=Math.min(100,h.energy+40)
      w.effects.push({kind:'repair',id:h.id,p:{x:box.x,y:box.y},amount})
    }
  }
  // Standing still on a pad is risky. Damage interrupts repairs.
  for(const h of w.heroes){
    if(h.dead||h.giant||h.hurt||h.hp>=100)continue
    if(docks.some(p=>distance(h.p,p)<=DOCK_RADIUS)){
      if(w.tick%6===0){
        h.hp=Math.min(100,h.hp+2)
        if(w.tick%30===0)w.effects.push({kind:'repair',id:h.id,p:h.p,amount:0})
      }
    }
  }
}
