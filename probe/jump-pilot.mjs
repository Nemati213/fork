import {angle,along,distance,valid,obstruction} from '../src/map.ts'
import {berth,jumpWait,jumpCost,launchCost,BODY} from '../src/lab.ts'

export const tactics=['evade','behind','return','wall']
const options={
  speed:[200,360,480,600,900],energy:[4,8,12,24],bounces:[0,0,1,2],
  stop:[0,0,0,150,250,400],guide:['none','seek','cursor'],trigger:['release','press']
}
export function pearl(tactic,pick,parent){
  const g={tactic}
  for(const [key,values] of Object.entries(options))
    g[key]=parent&&pick([true,true,false])?parent[key]:pick(values)
  if(tactic==='return'){
    g.stop||=150
    g.energy=Math.max(g.energy,8)
    g.trigger='release' // The other key must be free for the attack.
  }
  return g
}

// Space launches. With a jump on LMB down, shoot on LMB up. An empty
// press can fail independently of the shot, just as in the editor.
export function attach(ops,g){
  const {speed,energy,bounces,stop,guide,trigger}=g
  for(const o of ops){
    if(o.event==='tick'||o.event==='hit')o.key='LMB'
    if(trigger==='press'&&o.event==='press')o.event='release'
  }
  const key='Space',handle='pearl',tick={event:'tick',key,handle:'p'}
  ops.push({event:'press',key,op:'create',handle,speed,energy,bounces})
  if(guide!=='none')ops.push({...tick,op:'turn',rate:720,...(guide==='seek'?{nearest:320}:{})})
  if(stop)ops.push({...tick,op:'stop',after:stop})
  ops.push({event:trigger,key:trigger==='press'?'LMB':key,op:'jump',handle})
}

// Throw past a corner toward a spot with a clear shot. Wait until the
// shared walk puts a solid wall between the hero and the round.
function corner(p,b,dir,side){
  for(const d of [150,105,200])for(const offset of [.35,.65,.95,1.3,1.6])for(const s of [side,-side]){
    const q=along(p,dir+s*offset,d)
    if(valid(q)&&obstruction(p,q,BODY)===Infinity&&obstruction(q,b,BODY)===Infinity)return q
  }
}

export function jumper(g,side,cost){
  const {tactic,trigger,guide}=g,press=trigger==='press'
  let active=false,goal,attacked=false,launch=-100,held=false
  return (w,h,{target:b,threat,visible},input,shoot)=>{
    const t=w.tick,p=h.p,dir=angle(p,b),gap=distance(p,b)
    const s=active&&w.shots.find(s=>s.owner===h.id&&s.handle==='pearl')
    const down=held
    held=false
    if(!s)active=false
    const blocked=obstruction(p,b,BODY)!==Infinity
    if(!s&&!h.dashCool&&t-launch>30&&t%5===0&&visible&&!down&&h.energy>=launchCost(g)+jumpCost(90)){
      goal=undefined
      if(tactic==='wall'&&blocked)goal=corner(p,b,dir,side)
      if(tactic==='behind'&&!blocked&&gap>65&&gap<235)
        goal=along(along(b,dir,90),dir+side*Math.PI/2,80)
      if(tactic==='evade'&&threat)goal=along(p,dir+side*2.15,155)
      if(tactic==='return'&&!blocked&&h.energy>=launchCost(g)+cost)goal=along(p,dir+side*2.5,85)
      if(goal){
        launch=t;active=true;attacked=false
        return {...input,aim:angle(p,goal),cursor:goal,dash:true,fire:false}
      }
    }
    let go=false
    if(s&&Math.abs(s.p.x-p.x)<410&&Math.abs(s.p.y-p.y)<355){
      const end=berth(s),way=end&&distance(p,end),near=end&&distance(end,b)
      const behind=end&&(end.x-b.x)*(b.x-p.x)+(end.y-b.y)*(b.y-p.y)>0
      const cross=end&&obstruction(p,end,0)!==Infinity
      const ready=end&&!jumpWait(s)&&!h.dashCool&&h.energy>=jumpCost(way)
      go=ready&&(
        tactic==='evade'&&way>=95&&near>gap||
        tactic==='behind'&&behind&&near<120&&near<gap||
        tactic==='return'&&attacked&&!s.speed&&way>60||
        tactic==='wall'&&cross&&obstruction(end,b,BODY)===Infinity)
      if(go){
        active=false
        input.aim=angle(end,input.cursor)
        shoot=shoot&&h.energy>=cost+jumpCost(way)
      }else if(press||t-launch<42&&(tactic==='behind'||tactic==='evade'||attacked))shoot=false
      else if(shoot&&h.energy>=cost)attacked=true
      if(active&&guide==='cursor'&&!shoot&&s.speed)input.cursor=goal
    }else if(s)shoot=!press&&shoot
    held=press&&(go||shoot)
    return {...input,dash:!press&&active,fire:press?held:shoot}
  }
}
