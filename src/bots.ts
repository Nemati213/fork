import {angle,along,contact,distance,docks,obstruction,R,valid,walls,type Point} from './map.ts'
import {abilityCost,BLAST,idle,shotCost,type Input} from './abilities.ts'
import {GIANT_R} from './giant.ts'
import type {Shot} from './flight.ts'
import {actionCost,jumpWait,live,type LabKey,type Program} from './lab.ts'
import {REGEN,type World,type Hero} from './world.ts'

function nearest<T extends Point>(p:Point,points:T[],limit=Infinity){
  let best:T|undefined
  for(const candidate of points){
    const d=distance(p,candidate)
    if(d<limit){best=candidate;limit=d}
  }
  return best
}

// Route past the first intervening block. A two-corner detour avoids
// flipping direction halfway along the long edge of a rectangular wall.
const corners=(r:number)=>walls.map(w=>{
  const pad=r+9
  return [w.x-pad,w.x+w.w+pad].flatMap(x=>
    [w.y-pad,w.y+w.h+pad].map(y=>({x,y}))).filter(p=>valid(p,r))
})
const turns=new Map([R,GIANT_R].map(r=>[r,corners(r)]))
function steer(from:Point,to:Point,r=R){
  const t=obstruction(from,to,r)
  if(t===Infinity)return angle(from,to)
  const hit=along(from,angle(from,to),distance(from,to)*t)
  const index=walls.findIndex(w=>hit.x>=w.x-r-.01&&hit.x<=w.x+w.w+r+.01&&
    hit.y>=w.y-r-.01&&hit.y<=w.y+w.h+r+.01)
  let next=to,cost=Infinity
  const around=turns.get(r)![index]??[]
  for(const a of around){
    if(distance(from,a)<4||obstruction(from,a,r)!==Infinity)continue
    for(const b of around){
      if(a!==b&&obstruction(a,b,r)!==Infinity)continue
      const length=distance(from,a)+distance(a,b)+distance(b,to)
      const penalty=obstruction(b,to,r)*distance(b,to)<260?320:0
      if(length+penalty<cost){next=a;cost=length+penalty}
    }
  }
  return angle(from,next)
}

// The boss walks to the nearest hero in sight, or to the zone. His volleys come as often as
// his energy allows, and halfway between them goes the ring around him.
function prowl(w:World,h:Hero):Input{
  const {p,kit}=h
  const prey=nearest(p,w.heroes.filter(o=>o!==h&&!o.dead&&!o.shield&&obstruction(p,o.p,8)===Infinity).map(o=>o.p),620)
  const goal=prey??w.zone,walk=steer(p,goal,GIANT_R),pace=distance(p,goal)>(prey?190:40)?.28:0
  const period=Math.ceil((shotCost(kit)+abilityCost(kit))/REGEN)+4,clock=w.tick%period
  return {aim:prey?angle(p,prey):walk,x:Math.cos(walk)*pace,y:Math.sin(walk)*pace,
    fire:!!prey&&!clock,dash:!!prey&&clock===period>>1}
}
// Bots from this far away leave their business and come to fight the boss.
const CALL=900
// A foreign round that is about to hit the hero or the shield around him.
const inbound=(w:World,{id,p}:Hero,size=0)=>w.shots.find(s=>s.owner!==id&&s.speed&&
  contact(s.p,along(s.p,s.aim,200),p,p,R+size/2)<1)

// The third button of a program. It works between the shots and only with energy to spare,
// so a bot with three buttons still shoots as often as one with two.
const HELD=40
function third(w:World,h:Hero,{ops}:Program,names:ReadonlySet<string>,target:Point|undefined,
  {beat,threat,rich}:{beat:boolean,threat:boolean,rich:boolean}):boolean{
  const own=ops.filter(op=>op.key==='E'&&op.event!=='tick'&&op.event!=='hit')
  if(!own.length)return false
  const down=w.codes![h.id].extraDown,round=(handle:string)=>w.shots.find(s=>s.owner===h.id&&s.handle===handle)
  const close=(s:Shot|undefined,reach:number)=>!!s&&!!target&&distance(s.p,target)<reach
  // A second press does something else with the round that waits on the field.
  const second=own.find(op=>op.event==='press'&&op.alive!==undefined&&names.has(op.alive))
  if(second){
    if(down)return false
    if(second.op==='jump')return threat&&!h.dashCool&&!jumpWait(round(second.handle)!)
    return second.op==='burst'?close(round(second.handle),BLAST):beat&&!!target
  }
  // Holding it pulls or pushes with a round of another button.
  const drag=own.find(op=>op.event==='hold'&&op.op==='push'&&!own.some(o=>o.op==='create'&&o.handle===op.handle))
  if(drag?.op==='push')return close(round(drag.handle),drag.reach)
  const leap=own.find(op=>op.op==='jump'),made=w.shots.find(s=>s.owner===h.id&&s.originKey==='E'&&s.handle!==undefined)
  if(down){
    if(leap?.event==='release'){
      const anchor=round(leap.handle)
      return !!anchor&&(jumpWait(anchor)>0||h.dashCool>1)
    }
    return own.some(op=>op.event!=='press')&&!!made&&w.tick-made.born!<HELD
  }
  if(!rich)return false
  const field=ops.find(op=>op.op==='field'&&(op.key==='E'||op.key===undefined&&own.some(o=>o.op==='create')))
  if(field?.op==='field')return !made&&!!inbound(w,h,field.size)
  if(leap?.event==='press'){
    const anchor=round(leap.handle)
    return threat&&!h.dashCool&&!!anchor&&!jumpWait(anchor)
  }
  if(leap||own.some(op=>op.op==='dash'))return threat&&!h.dashCool
  return beat&&!!target
}

// Only the hero closest to a target attacks it. Three bots used to open fire on a
// newcomer at once and the first life lasted 1.5 seconds. Another hero takes over
// when the closest one leaves or dies.
const taken=(w:World,h:Hero,o:Hero)=>{
  const mine=distance(h.p,o.p)
  return w.heroes.some(b=>b!==h&&b!==o&&!b.dead&&distance(b.p,o.p)<mine)
}
// In the free battle bots shoot slower and wider at anyone who has not won this many
// fights yet. A 90 second round is too short for that, it would stay easy to the end.
export const LEARNING=3

function intent(w:World,h:Hero):Input{
  const {p,id}=h
  const phase=w.tick*.014+id*2.094
  const capture=w.mode==='round'||id<=3||id===12
  const home=docks[Math.floor((id-4)/2)%docks.length]??docks[0]
  const targets=w.heroes.filter(o=>o!==h&&!o.giant&&!o.dead&&!o.shield&&distance(o.p,p)<585&&
    obstruction(p,o.p,8)===Infinity).sort((a,b)=>distance(a.p,p)-distance(b.p,p)||a.id-b.id)
  // Everybody strikes the boss together, and meanwhile nobody near him hunts the others.
  const giant=w.heroes.find(o=>o.giant&&!o.dead&&distance(o.p,p)<CALL)
  const met=giant&&!giant.shield&&distance(giant.p,p)<585&&obstruction(p,giant.p,8)===Infinity
  const enemy=met?giant:targets.find(o=>!taken(w,h,o))
  const ease=w.duel?(id?w.duel.ease:0):enemy&&!enemy.giant&&w.mode==='free'?Math.max(0,1-enemy.kills/LEARNING):0
  const gap=enemy?distance(p,enemy.p):Infinity
  const supply=nearest(p,w.crates.filter(b=>!b.wait||(b.loot&&(h.hp<100||h.energy<99))),capture?240:640)
  const heal=h.hp<46&&w.mode==='free'?nearest(p,docks,710):undefined
  const gem=h.energy<29?nearest(p,w.gems.filter(g=>!g.wait),155):undefined
  let goal=capture?along(w.zone,phase,90):along(home,phase*.55,425)
  if(supply&&(!capture||supply.loot))goal=supply
  if(giant&&!met)goal=giant.p
  if(enemy&&gap<420&&(met||!capture||distance(p,w.zone)<235)){
    // Different preferred engagement ranges for aggressive and cautious bots.
    const spacing=130+55*(id%3)+(met?GIANT_R:0)
    const side=(id%2?1:-1)*.52
    goal=along(enemy.p,angle(enemy.p,p)+side,spacing)
  }
  if(gem)goal=gem
  if(heal)goal=along(heal,phase*1.7,66)
  const box=supply&&!supply.wait&&distance(supply,p)<320&&obstruction(p,supply,8)===Infinity?supply:null
  const target=enemy?.p??box
  const aim=target?angle(p,target)+(enemy ? (.105+.08*ease)*Math.sin(phase*3):0):angle(p,goal)
  const threat=!h.dashCool&&h.energy>60&&w.tick%23===id%23&&w.shots.some(s=>
    s.owner!==id&&contact(s.p,along(s.p,s.aim,127),p,p,R+6)<1)
  const walk=threat?aim+Math.PI/2:steer(p,goal)
  const pace=Math.min(.48+(id%4)*.045,distance(p,goal)/5)
  // Guided shots correct some of the aim error. Give beginners a longer opening.
  const rival=w.rivals?.[id]
  const period=Math.round((40+(id%5)*4)*(1+(rival?1.2:.6)*ease)),clock=w.tick+id*13
  const fire=!!target&&clock%period===0
  const input:Input={aim,x:Math.cos(walk)*pace,y:Math.sin(walk)*pace,dash:threat,fire}
  if(!rival)return input

  const {program:full,down,spaceDown}=w.codes![id],names=live(w.shots,id)
  const price=(key:LabKey)=>actionCost(full,key,names)
  input.cursor=target??goal
  const more=full.ops.some(op=>op.key==='E')
  if(more&&third(w,h,full,names,target??undefined,{beat:(clock+(period>>1))%(2*period)===0,threat,
    rich:h.energy>=Math.min(100,price('E')+price('LMB'))}))input.extra=true
  const program=more?{...full,ops:full.ops.filter(op=>op.key!=='E')}:full
  const field=program.ops.find(op=>op.op==='field')
  if(field){
    // A stationary mirror needs an actual incoming round. A moving field
    // can also lead an attack when the opponent holds fire.
    const incoming=inbound(w,h,field.size)
    // A field of on.tick has no key of its own, then the round that carries it tells.
    const key=field.key??(program.ops.every(op=>op.op!=='create'||op.key==='Space')?'Space':'LMB')
    if(key==='Space'){
      // The gun keeps its own rhythm. Four quick shots at the first threat used to kill a beginner at once.
      const own=w.shots.find(s=>s.owner===id&&s.field)
      input.dash=spaceDown?!!own&&w.tick-own.born!<150:!!incoming&&!own&&h.energy>=price('Space')
      input.fire=fire&&(spaceDown||!input.dash)&&h.energy>=price('LMB')
      return input
    }
    if(incoming)input.aim=angle(p,incoming.p)
    input.dash=false
    input.fire=!down&&h.energy>=price('LMB')&&
      (incoming?clock%4===0:field.mode==='absorb'&&fire)
    if(down&&program.ops.some(op=>op.event==='release')){
      const barrier=w.shots.find(s=>s.owner===id&&s.handle)
      input.fire=!!barrier&&w.tick-barrier.born!<24
    }
    return input
  }
  const jump=program.ops.find(op=>op.op==='jump')
  if(jump){
    // Keep the anchor until the dash recovers. A moving pearl only needs
    // a short head start, or the return trip costs more than a full tank.
    const key=jump.key,held=key==='Space'?spaceDown:down
    const anchor=held&&w.shots.find(s=>s.owner===id&&s.handle===jump.handle)
    const hold=!!anchor&&(jumpWait(anchor)>0||!anchor.speed&&h.dashCool>1)
    const ready=!h.dashCool&&h.energy>=75
    if(key==='LMB'){
      input.fire=held?hold:fire&&ready
      input.dash=false
    }else{
      const raid=program.ops.some(op=>op.op==='dash')
      input.dash=held?hold:ready&&(raid?fire&&gap<240:threat)
      if(!raid&&input.dash)input.aim=walk
      input.fire=fire&&(!input.dash||raid&&held)&&h.energy>=price('LMB')
    }
    return input
  }
  // Guide the last launch until it can spread just in front of the target.
  if(down&&program.ops.some(op=>op.key==='LMB'&&op.event==='release')){
    const shot=w.shots.find(s=>s.owner===id&&s.handle&&s.originKey==='LMB')
    // A wide split sends most of the energy past the target. Ram with the whole round
    // and split it only after a miss.
    const wide=program.ops.some(op=>op.op==='split'&&op.key==='LMB'&&op.event==='release'&&op.spread>120)
    input.fire=!!target&&!!shot&&(wide?w.tick-shot.born!<90:w.tick-shot.born!<55&&distance(shot.p,target)>65)
    input.dash=false
  }else if(fire||threat){
    // Alternate a second attack with the first. Save a movement skill for dodging.
    const dodge=program.ops.some(op=>op.key==='Space'&&op.op==='dash'&&op.event==='press')
    const skill=actionCost(program,'Space'),gun=actionCost(program,'LMB')
    input.dash=skill>0&&h.energy>=price('Space')&&(dodge?threat:fire&&(gun?clock%(2*period)!==0:!h.dashCool&&gap<330))
    input.fire=fire&&!input.dash&&gun>0&&h.energy>=price('LMB')
  }
  // A second press that sets off a waiting round is worth it only next to the target.
  for(const op of program.ops){
    if(op.op!=='burst'||op.event!=='press'||op.alive!==op.handle||!names.has(op.handle))continue
    const ready=!!target&&w.shots.some(s=>s.owner===id&&s.handle===op.handle&&distance(s.p,target)<BLAST)
    if(op.key==='LMB')input.fire=ready&&!down
    else input.dash=ready&&!spaceDown
  }
  return input
}

// A network room also drives hero 0 while no player holds that seat.
export function bots(w:World,all=false,seats?:ReadonlyMap<number,{online:boolean}>):Record<number,Input>{
  const result:Record<number,Input>={}
  for(const h of w.heroes){
    if(!h.id&&!all||h.dead||seats?.get(h.id)?.online)continue
    if(w.range){
      const offset=40+Math.sin(w.tick*.018)*118-h.p.y
      result[h.id]={...idle,y:Math.sign(offset)*Math.min(1,Math.abs(offset)/4.7),aim:Math.PI}
    }else result[h.id]=h.giant?prowl(w,h):intent(w,h)
  }
  return result
}
