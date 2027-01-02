import {angle, along, distance, valid, obstruction, contact, R, type Point} from './map.ts'
import {type Kit, type Input, type Wave, HZ, BLAST, slots, idle, kits, plan, validInput} from './abilities.ts'
import {camps, crowded, DEFAULT_HEROES, supplies, crystals, collector, spawnNear, updateSupplies, type Supply,
  CRATE_RADIUS, REFILL, KILL_VALUE, CRATE_VALUE, REVENGE, bounty} from './arena.ts'
import {spawn, pathOf, finishStep, BULLET, type Shot} from './flight.ts'
import {DOSE,DRIP,labStarts,land,look,MAX_POISON,pace,runLab,shove,stronger,type LabState,type Landing,type Program,type Slow} from './lab.ts'
import {resolveFields} from './lab-fields.ts'
import {answers} from './answers.ts'
import {LEARNING} from './bots.ts'
import {ARRIVAL,GIANT_FIRST,GIANT_HP,GIANT_REST,guise,health,landing,shares,size,wound} from './giant.ts'
import type {Rule} from './rules.ts'
export {BULLET, SHOT_SPEED, SHOT_LIFE, type Shot} from './flight.ts'
export { bots } from './bots.ts'

export const ROUND=90*HZ, ZONE=154
export const REGEN=.95
export const regen=(w:World)=>w.lab?15/HZ:w.range?1:w.rule==='flow'?REGEN*2:REGEN
// Steps between a death and the return, outside the range.
export const RETURN=108
export type Mode='free'|'round'|'range'
type Event=Wave & {owner:number,due:number}
export type Effect={kind:'blast'|'split'|'hit'|'burst'|'dash'|'jump'|'shot'|'pickup'|'wall'|'open'|'repair'|'chip'|'block',id:number,p:Point,end?:Point,amount?:number,
  // How much of the amount is poison.
  poison?:number,source?:number,aim?:number,parts?:[number,number][],
  // What the winner of a fight in the free battle got, and whether he had a score to settle.
  points?:number,revenge?:boolean}
export type Hero={
  id:number,p:Point,prev:Point,aim:number,kit:Kit,hp:number,energy:number,
  cool:number,dashCool:number,held:boolean,score:number,kills:number,
  dead:number,killer:number,shield:number,flash:number,error:string,hurt:number,zoneTicks:number,
  // Left by hits of Lab programs: the share of speed lost and poison per attacker.
  slow?:Slow,poison?:[owner:number,left:number][],
  // Victories since the last death, and the hero who caused it. Only the free battle counts them.
  streak?:number,grudge?:number,
  // Only the boss has it: who hurt him in this visit and how much.
  giant?:[owner:number,amount:number][]
}
export type World={
  tick:number,mode:Mode,range:boolean,zone:Point,heroes:Hero[],shots:Shot[],queue:Event[],crates:Supply[],
  effects:Effect[],gems:(Point & {wait:number})[],control:number,
  // A hero listed in codes acts through a Lab program instead of a kit.
  // lab marks the practice range and is the same object as codes[0].
  // rivals names the bundled programs of local bots, pool holds everything they may take.
  codes?:Record<number,LabState>,lab?:LabState,rivals?:Record<number,string>,pool?:Rival[],
  // The last rival who changed his program because of the player.
  answered?:{id:number,name:string,tick:number},
  // The program that beat the player. Its owner may already hold another one.
  beaten?:string,
  // The range has fixed places. targets and ring only change the picture.
  starts?:Point[],targets?:number[],ring?:Point&{r:number},
  // The hero a replay points at.
  focus?:number,
  // The name over the rival in a duel shown on the range.
  caption?:string,
  // The own hero starts on the right, so the free side of the picture is on the left.
  flip?:boolean,
  // One against one until somebody wins this many fights. No zone, no crystals. ease from 1
  // to 0 is how much slower and wider than usual the rival shoots.
  duel?:{goal:number,ease:number},
  // The law that is different in this round.
  rule?:Rule
}
function hero(id:number,p:Point,kit:Kit,aim:number):Hero{
  return {id,p,prev:p,kit,aim,hp:100,energy:100,cool:0,dashCool:0,held:false,
    score:0,kills:0,dead:0,killer:-1,shield:0,flash:0,error:'',hurt:0,zoneTicks:0}
}

export function create(kit=kits[0],mode:Mode='free',size=DEFAULT_HEROES):World{
  const range=mode==='range'
  const heroes=range?[hero(0,{x:-148,y:40},kit,0),hero(1,{x:193,y:40},kits[0],Math.PI)]:
    camps.slice(0,mode==='round'?4:size).map((p,id)=>
      hero(id,{...p},id?kits[id%kits.length]:kit,id?angle(p,camps[0]):-.45))
  return {mode,range,heroes,tick:0,shots:[],queue:[],zone:{x:42,y:-12},effects:[],
    gems:range?[]:crystals(),crates:mode==='free'?supplies():[],control:-1}
}
// The boss takes the last number and waits for his time like a fallen hero.
export function summon(w:World){
  w.heroes.push({...hero(w.heroes.length,{...w.zone},guise(GIANT_HP),0),hp:0,dead:GIANT_FIRST,giant:[]})
  return w
}
export function createLab(program:Program,armed=false,starts:Point[]=labStarts){
  const w=create(kits[0],'range')
  w.starts=starts
  w.targets=[1,3]
  w.heroes=starts.map((p,id)=>hero(id,{...p},{...kits[0],count:1},id?Math.PI:0))
  w.heroes[2].kit={...kits[0],count:1,speed:10,power:14,radius:7}
  w.lab={...labState(program,armed),ran:[]}
  w.codes={0:w.lab}
  return w
}
export function labState(program:Program,armed=false):LabState{
  return {program,down:false,spaceDown:false,extraDown:false,spent:0,used:0,notice:'',error:'',armed,blocked:0}
}
// source is kept for a program of the author, he may change the saved one during the battle.
export type Rival={name:string,program:Program,source?:string}
export function createBattle(program:Program,rivals:Rival[]=[]):World{
  const w:World={...create(),codes:{0:labState(program)}}
  // Two chase the zone, three guard different docks. Only local bots get sample names.
  if(rivals.length){
    w.rivals={}
    w.pool=rivals
    for(const [i,id] of [2,12,4,6,8].entries()){
      const rival=rivals[i%rivals.length]
      w.codes![id]=labState(rival.program)
      w.rivals[id]=rival.name
    }
  }
  return w
}

// A rival beaten by the player returns with a program that works against the player's own,
// so one trick does not last and there is a reason to change the code again.
function answer(w:World,h:Hero){
  if(!w.rivals?.[h.id]||h.killer!==0||w.heroes[0].kills<LEARNING)return
  const played=Object.values(w.rivals),good=answers(w.codes![0].program)
  if(good.includes(w.rivals[h.id]))return
  const next=w.pool!.find(r=>r.name===good.find(name=>!played.includes(name)))
  if(!next)return
  w.codes![h.id]=labState(next.program)
  w.rivals[h.id]=next.name
  // The old rounds would obey the new program.
  w.shots=w.shots.filter(s=>s.owner!==h.id)
  w.answered={id:h.id,name:next.name,tick:w.tick}
}

export function changeProgram(w:World,program:Program){
  const me=w.codes![0]
  me.program=program
  me.error=me.notice=''
  w.shots=w.shots.filter(s=>s.owner)
}
// A duel of the ladder. The rival comes to the player himself.
export function createDuel(program:Program,rival:Rival,ease=0,goal=2):World{
  const w=create(undefined,'round')
  w.heroes.length=2
  w.gems=[]
  w.duel={goal,ease}
  w.codes={0:labState(program),1:labState(rival.program)}
  w.rivals={1:rival.name}
  // A moment to look around, as after a return.
  for(const h of w.heroes)h.shield=90
  return w
}
// The round is out of time, or the duel is decided.
export const ended=(w:World)=>w.mode==='round'&&(w.tick>=ROUND||!!w.duel&&w.heroes.some(h=>h.kills>=w.duel!.goal))
export const ranking=(w:World)=>w.heroes.filter(h=>!h.giant).sort((a,b)=>b.score-a.score||b.kills-a.kills||a.id-b.id)

function respawn(w:World,h:Hero){
  let p=w.range?{x:h.id?193:-148,y:40}:w.zone
  if(w.starts)p={...w.starts[h.id]}
  if(w.mode==='free')p=h.giant?h.p:spawnNear(w,h)
  if(w.mode==='round'){
    let best=-1
    for(let i=0;i<16;i++){
      const test=along(w.zone,(h.id*4+i)*Math.PI/8,395)
      if(!valid(test,R+10))continue
      const gap=Math.min(...w.heroes.filter(o=>o!==h&&!o.dead).map(o=>distance(test,o.p)))
      if(gap>best){p=test;best=gap}
    }
  }
  h.hp=health(h)
  h.energy=100
  h.prev=h.p=p
  h.cool=h.dashCool=h.flash=h.hurt=0
  h.shield=w.range?0:90
  heal(h)
}
function heal(h:Hero){
  delete h.slow
  delete h.poison
}

function launch(w:World,h:Hero,wave:Wave){
  const origin=wave.anchor??h.p
  for(const packet of wave.packets){
    const shot=spawn(packet,origin,h.id,w.tick)
    if(w.rule==='rubber')shot.bounces+=2
    w.shots.push(shot)
  }
  w.effects.push({kind:'shot',id:h.id,p:origin,aim:wave.packets[0].aim})
}

type Target=Hero|Supply
function pointAt(h:Hero,t:number){
  if(t===0)return h.prev
  if(t===1)return h.p
  return {x:h.prev.x+t*(h.p.x-h.prev.x),y:h.prev.y+t*(h.p.y-h.prev.y)}
}
function impacts(w:World,oldCount:number){
  const reflected=w.codes&&resolveFields(w,w.codes,oldCount)
  const keep:Shot[]=[]
  const damage=new Map<Hero,Map<number,number>>()
  const impactsOnCrates=new Map<Supply,Map<number,number>>()
  function hurt(v:Target,owner:number,power:number){
    if(power<=0)return
    if(w.rule==='glass'&&'id' in v)power*=2
    const hits=('id' in v?damage.get(v):impactsOnCrates.get(v))??new Map<number,number>()
    if('id' in v)damage.set(v,hits)
    else impactsOnCrates.set(v,hits)
    hits.set(owner,(hits.get(owner)??0)+power)
  }
  const landings:{h:Hero,owner:number,hit:Landing}[]=[],held=new Map<number,number>()
  // A program may turn a part of the damage into something else.
  function program(s:Shot,h:Hero,p:Point,aim:number){
    const lab=s.born===undefined?undefined:w.codes?.[s.owner],{owner}=s
    if(!lab)return
    // A round absorbed in this step has no power and holds no place.
    const used=held.get(owner)??w.shots.reduce((n,b)=>n+(b.owner===owner&&b.power?slots(b):0),0)+
      w.queue.reduce((n,e)=>n+(e.owner===owner?e.packets.reduce((m,b)=>m+slots(b),0):0),0)
    const hit=land(w,lab,s,h.id,p,aim,used)
    if(!hit)return
    held.set(owner,used-1+hit.shards.length)
    s.power=hit.power
    s.blast=hit.blast
    if(hit.shards.length)w.effects.push({kind:'split',id:owner,p,source:h.id})
    landings.push({h,owner,hit})
    return hit.shards
  }
  function impact(s:Shot,p:Point,direct?:Target){
    if(!s.blast){if(direct)hurt(direct,s.owner,s.power);return}
    w.effects.push({kind:'blast',id:s.owner,p})
    const targets:Target[]=direct?[direct]:[]
    for(const h of w.heroes){
      if(h===direct||h.id===s.owner||h.dead||h.shield||distance(p,h.p)>BLAST+size(h))continue
      if(obstruction(p,h.p,0)===Infinity)targets.push(h)
    }
    for(const box of w.crates){
      if(box!==direct&&!box.wait&&distance(p,box)<=BLAST+CRATE_RADIUS&&obstruction(p,box,0)===Infinity)targets.push(box)
    }
    // A blast shares the original damage budget, even in a dense cluster.
    // The remainder goes to the closest targets, not to the smallest numbers.
    const n=targets.length,far=(v:Target)=>v===direct?-1:distance(p,'id' in v?v.p:v)
    if(s.power%n)targets.sort((a,b)=>far(a)-far(b))
    targets.forEach((v,j)=>hurt(v,s.owner,Math.floor(s.power/n)+Number(j<s.power%n)))
  }
  if(w.tick%DRIP===0)for(const h of w.heroes){
    if(!h.poison||h.dead)continue
    // Poison weakens but never kills. The last point needs a hit, or 6 more damage would
    // turn every homing round of 100 energy into a kill with one touch.
    const share=Math.floor((h.hp-1)/h.poison.length)
    // A player's own client knows no attackers and waits for the server.
    for(const [owner,left] of h.poison)if(w.heroes[owner])hurt(h,owner,Math.min(left,DOSE,share))
    h.poison=h.poison.map(([owner,left]):[number,number]=>[owner,left-DOSE]).filter(([,left])=>left>0)
    if(!h.poison.length)delete h.poison
  }
  const dripped=new Map([...damage].map(([h,hits])=>[h,new Map(hits)]))
  flight: for(const [i,s] of w.shots.entries()){
    if(reflected&&!s.power)continue
    const radius=s.radius??BULLET
    const parts=pathOf(s,reflected?.get(s))
    for(const part of parts){
      const {a,b,from,to}=part
      let time=part.wall?1:Infinity,near=0,victim:Target|undefined
      // Test swept bounds before interpolating both ends of a ricochet.
      const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y)
      for(const h of w.heroes){
        if(h.id===s.owner||h.id===s.skip||h.dead||h.shield)continue
        const {p,prev}=h,reach=radius+size(h)
        if(p.x<left-reach&&prev.x<left-reach||p.x>right+reach&&prev.x>right+reach||
          p.y<top-reach&&prev.y<top-reach||p.y>bottom+reach&&prev.y>bottom+reach)continue
        const start=i<oldCount?pointAt(h,from):p,t=contact(a,b,start,i<oldCount?pointAt(h,to):p,reach)
        if(t>time||t===time&&!victim)continue
        // A round fired in a crowd starts inside two bodies. The closer one takes it.
        const d=distance(a,start)-size(h)
        if(t<time||d<near){time=t;near=d;victim=h}
      }
      for(const crate of w.crates){
        if(crate.wait||Math.abs(crate.x-a.x)>26+radius+CRATE_RADIUS||
          Math.abs(crate.y-a.y)>26+radius+CRATE_RADIUS)continue
        const t=contact(a,b,crate,crate,radius+CRATE_RADIUS)
        if(t<time){time=t;victim=crate}
      }
      if(victim){
        const p={x:a.x+(b.x-a.x)*time,y:a.y+(b.y-a.y)*time}
        const shards='id' in victim&&program(s,victim,p,a.x===b.x&&a.y===b.y?s.aim:angle(a,b))
        impact(s,p,victim)
        if(shards)keep.push(...shards)
        continue flight
      }
      if(part.wall)w.effects.push({kind:'wall',id:s.owner,p:b})
    }
    const last=parts[parts.length-1]
    const next=finishStep(s,last)
    if(!next.length)impact(s,last.b)
    if(next.length===2)w.effects.push({kind:'split',id:s.owner,p:last.b})
    keep.push(...next)
  }
  w.shots=keep
  const credit=(hits:Map<number,number>)=>[...hits].sort(([a,x],[b,y])=>y-x||a-b)[0][0]
  for(const [box,hits] of impactsOnCrates){
    const id=credit(hits)
    box.hp=Math.max(0,box.hp-[...hits.values()].reduce((a,b)=>a+b,0))
    w.effects.push({kind:box.hp?'chip':'open',id,p:{x:box.x,y:box.y}})
    if(!box.hp){
      w.heroes[id].score+=CRATE_VALUE
      box.wait=REFILL;box.loot=true
    }
  }
  settle(w,landings)
  // Two heroes may end each other in one step. Prices and grudges are those from before it.
  const before=new Map(w.heroes.map(h=>[h.id,{price:bounty(h.streak),grudge:h.grudge}]))
  const won=new Map<Hero,number>(),fallen:Hero[]=[],drunk=new Map<number,number>()
  for(const [h,hits] of damage){
    const sum=(parts?:Map<number,number>)=>[...parts?.values()??[]].reduce((a,b)=>a+b,0)
    const drips=dripped.get(h),amount=sum(hits),poison=sum(drips)
    h.hp=Math.max(0,h.hp-amount)
    if(w.rule==='thirst')for(const [id,n] of hits)drunk.set(id,(drunk.get(id)??0)+n)
    h.flash=6
    h.hurt=HZ*2
    w.effects.push({kind:'hit',id:h.id,p:h.p,amount,...(poison?{poison}:{}),source:hits.has(0)?0:credit(hits),parts:[...hits]})
    if(h.giant)h.giant=wound(h.giant,hits)
    if(!h.hp){
      h.dead=w.range?32:h.giant?GIANT_REST:RETURN
      // Poison never kills, so the kill belongs to the hits of this step.
      h.killer=credit(new Map([...hits].map(([id,n])=>[id,n-(drips?.get(id)??0)])))
      heal(h)
      w.queue=w.queue.filter(e=>e.owner!==h.id)
      if(h.giant){
        // He is nobody's victory. Everyone is paid for his own part of the work.
        const parts=shares(h.giant)
        for(const [id,points] of parts)w.heroes[id].score+=points
        h.giant=[]
        w.effects.push({kind:'burst',id:h.id,p:h.p,source:h.killer,parts})
        continue
      }
      if(!h.id&&w.rivals)w.beaten=w.rivals[h.killer]
      const killer=w.heroes[h.killer]
      killer.kills++
      const due:Partial<Effect>={}
      // The boss collects neither points nor grudges.
      if(killer.giant)fallen.push(h)
      else if(w.mode==='free'){
        const revenge=before.get(killer.id)!.grudge===h.id
        due.points=KILL_VALUE+before.get(h.id)!.price+(revenge?REVENGE:0)
        if(revenge){due.revenge=true;delete killer.grudge}
        killer.score+=due.points
        won.set(killer,(won.get(killer)??0)+1)
        fallen.push(h)
      }
      w.effects.push({kind:'burst',id:h.id,p:h.p,source:killer.id,...due})
    }
  }
  // After all the blows of the step, so a healed hero cannot outlive the one that came first.
  for(const [id,n] of drunk){
    const h=w.heroes[id],amount=Math.min(100-h.hp,Math.floor(n/2))
    if(h.dead||amount<=0)continue
    h.hp+=amount
    w.effects.push({kind:'repair',id,p:h.p,amount})
  }
  for(const [h,n] of won)h.streak=(h.streak??0)+n
  for(const h of fallen){
    delete h.streak
    if(!w.heroes[h.killer].giant)h.grudge=h.killer
  }
}

// All hits of a step count together, so neither their order nor hero numbers matter.
function settle(w:World,landings:{h:Hero,owner:number,hit:Landing}[]){
  for(const h of w.heroes)if(h.slow){
    const [percent,steps]=h.slow
    if(steps>1)h.slow=[percent,steps-1]
    else delete h.slow
  }
  const wanted=new Map<Hero,number>(),change=new Map<Hero,number>()
  for(const {h,owner,hit} of landings){
    if(hit.slow)h.slow=stronger(h.slow,hit.slow)
    if(hit.poison){
      const rest=(h.poison??[]).filter(([id])=>id!==owner),had=h.poison?.find(([id])=>id===owner)?.[1]??0
      h.poison=[...rest,[owner,Math.min(MAX_POISON,had+hit.poison)] as [number,number]].sort(([a],[b])=>a-b)
    }
    if(hit.drain)wanted.set(h,(wanted.get(h)??0)+hit.drain)
  }
  // Attackers share what the target has. Two heroes may drain each other at once.
  for(const {h,owner,hit} of landings){
    if(!hit.drain)continue
    const got=Math.floor(hit.drain*Math.min(1,h.energy/wanted.get(h)!)*100)/100,me=w.heroes[owner]
    change.set(h,(change.get(h)??0)-got)
    change.set(me,(change.get(me)??0)+got)
  }
  for(const [h,n] of change)h.energy=Math.max(0,Math.min(100,Math.round((h.energy+n)*100)/100))
}

export function step(w:World,inputs:Record<number,Input>){
  if(ended(w))return
  w.tick++
  w.effects=[]
  w.heroes.sort((a,b)=>a.id-b.id)
  const oldCount=w.shots.length
  if(w.mode==='round'){
    const t=w.tick/HZ
    // Without an enemy in sight bots walk to the zone.
    w.zone=w.duel?{...w.heroes[0].p}:{x:42+258*Math.sin(t*.165),y:-12+166*Math.sin(t*.29)}
  }
  if(w.mode==='free'){
    const time=w.tick/(HZ*105)
    w.zone={x:42+1150*Math.sin(time*2*Math.PI),y:-12+650*Math.sin(time*4*Math.PI)}
  }
  const ready=w.queue.filter(e=>e.due<=w.tick)
  w.queue=w.queue.filter(e=>e.due>w.tick)
  const plans=new Map<Hero,ReturnType<typeof plan>>()
  const returning:Hero[]=[],full=crowded(w)
  for(const h of w.heroes){
    let i=inputs[h.id]??idle
    if(w.lab){
      if(h.id===2&&!inputs[2])i={...idle,x:.48*Math.cos(w.tick*.016),aim:angle(h.p,w.heroes[0].p),
        fire:w.lab.armed&&!w.heroes[0].dead&&w.tick%90===30}
      else i={...i,fire:false,dash:false}
    }else if(w.codes?.[h.id])i={...i,fire:false,dash:false}
    h.prev=h.p
    h.error=''
    if(h.giant){
      // He walks in with the first kit, although he has no health while he is away.
      h.kit=guise(h.dead?GIANT_HP:h.hp)
      if(h.dead===ARRIVAL)h.prev=h.p=landing(w)
    }
    if(h.dead){
      // In larger rooms choose a free spot after everyone else has moved or dashed.
      if(h.dead===1&&full)returning.push(h)
      else if(!--h.dead)respawn(w,h)
      h.held=!!i.dash
      continue
    }
    h.shield=Math.max(0,h.shield-1)
    h.hurt=Math.max(0,h.hurt-1)
    h.flash=Math.max(0,h.flash-1)
    h.energy=Math.min(100,Math.round((h.energy+regen(w))*100)/100)
    h.cool=Math.max(0,h.cool-1)
    h.dashCool=Math.max(0,h.dashCool-1)
    const reserved=[...w.queue,...ready].filter(e=>e.owner===h.id)
    const active=w.shots.reduce((n,b)=>n+(b.owner===h.id?slots(b):0),0)+
      reserved.reduce((n,e)=>n+e.packets.reduce((m,b)=>m+slots(b),0),0)
    plans.set(h,plan({p:h.p,energy:h.energy,cool:h.cool,dashCool:h.dashCool,held:h.held,
      active,pending:w.queue.filter(e=>e.owner===h.id).length,pace:pace(h),size:size(h)},h.kit,i))
    if(validInput(i)){h.held=i.dash;h.aim=i.aim}
  }
  for(const [h,out] of plans){
    h.p=out.p;h.energy=out.energy;h.cool=out.cool;h.error=out.error
    // A longer wait than before means that the skill has just been used.
    h.dashCool=w.rule==='wind'&&out.dashCool>h.dashCool?Math.ceil(out.dashCool/2):out.dashCool
    if(out.dashed)w.effects.push({kind:'dash',id:h.id,p:h.prev,end:h.p})
    for(const e of ready)if(e.owner===h.id)launch(w,h,e)
    for(const wave of out.waves){
      h.shield=0
      if(wave.delay)w.queue.push({...wave,owner:h.id,due:w.tick+wave.delay})
      else launch(w,h,wave)
    }
  }
  let remaining=oldCount
  const seen=w.codes&&look(w)
  const program=(h:Hero)=>{
    const code=w.codes?.[h.id],player=inputs[h.id]??idle
    if(code&&validInput(player))remaining=runLab(w,code,h,player,remaining,seen)??remaining
  }
  for(const h of w.heroes)if(!returning.includes(h))program(h)
  // A button pressed in the very step of the return counts, as in a small room.
  for(const h of returning){
    h.dead=0
    respawn(w,h)
    program(h)
  }
  if(seen)shove(w,seen)
  impacts(w,remaining)
  if(w.range||w.duel)return
  // One step before the return, when nothing of this step looks at the rounds any more.
  if(w.pool)for(const h of w.heroes)if(h.dead===1)answer(w,h)
  for(const g of w.gems){
    if(g.wait){g.wait--;continue}
    const h=collector(w,g,R+10,o=>o.energy<99)
    if(h){
      const amount=Math.ceil(Math.min(25,100-h.energy))
      h.energy=Math.min(100,h.energy+25);g.wait=600
      w.effects.push({kind:'pickup',id:h.id,p:g,amount})
    }
  }
  if(w.mode==='free')updateSupplies(w)
  const inside=w.heroes.filter(h=>!h.giant&&!h.dead&&!h.shield&&distance(h.p,w.zone)<=ZONE)
  w.control=inside.length===1?inside[0].id:inside.length?-2:-1
  if(inside.length===1){
    const h=inside[0]
    h.zoneTicks++
    if(w.mode==='round'||h.zoneTicks%6===0)h.score++
  }
}
