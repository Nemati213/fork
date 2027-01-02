import { along, angle, distance, travel, type Point } from './map.ts'

export const HZ=60, MAX_SHOTS=36, MAX_EVENTS=3, BLAST=92
// A walking hero moves this far in one step.
export const WALK=4.7
export const SHOT_LIFE=44, SPLIT_AT=10, SKILL_COOLDOWN=66
// extra is the third button. Only programs use it, so it is absent unless it is down.
export type Input={x:number,y:number,aim:number,fire:boolean,dash:boolean,extra?:boolean,cursor?:Point,cancelHeld?:boolean}
export const idle:Input={x:0,y:0,aim:0,fire:false,dash:false}
export type Kit={
  name:string, spread:number, count:number, range:number,
  direction:'move'|'back'|'aim'|'stay', delays:number[], power:number, cooldown:number,
  layout:'fan'|'ring'|'row'|'manual', angles:number[], speed:number, radius:number, curve:number,
  bounce:boolean,split:boolean,blast:boolean,
  action:'off'|'pulse'|'copy'|'orbit', origin:'start'|'end', wait:number, force:number
}
const base={
  layout:'fan' as const,angles:[] as number[],speed:18,radius:8,curve:0,bounce:false,split:false,blast:false,
  action:'off' as const,origin:'end' as const,wait:0,force:24
}
export const kits:Kit[]=[
  {...base,name:'Стрелок',spread:16,count:3,range:148,direction:'move',delays:[0],power:30,cooldown:21},
  {...base,name:'Штурмовик',spread:54,count:6,range:220,direction:'move',delays:[0],power:42,cooldown:32},
  {...base,name:'Финт',spread:22,count:3,range:125,direction:'back',delays:[0,12],power:36,cooldown:35}
]
export const examples:Kit[]=[
  ...kits,
  {...kits[0],name:'Осколки',split:true,bounce:true,count:3,spread:35,power:36,direction:'back',action:'pulse',origin:'start',wait:24},
  {...kits[0],name:'Спутники',count:2,layout:'row',radius:10,power:32,action:'orbit',force:36,direction:'stay'},
  {...kits[1],name:'Водоворот',layout:'ring',curve:100,count:8,speed:13,range:115,action:'copy',origin:'start',wait:18},
  {...kits[0],name:'Комета',count:1,radius:13,speed:24,power:42,blast:true,cooldown:33,direction:'aim',action:'pulse',range:130}
]
export type Packet={
  aim:number,power:number,speed:number,radius:number,turn:number,bounces:number,
  split:boolean,blast:boolean,side?:number,orbit?:number
}
export type Wave={delay:number,packets:Packet[],anchor?:Point}
export type Snapshot={
  p:Point,energy:number,cool:number,dashCool:number,active:number,pending:number,held:boolean,pace?:number,size?:number
}
export const price=(d:number)=>Math.ceil(d*d/800)
export const dashDirections=['move','aim','back','left','right'] as const
export type DashDirection=typeof dashDirections[number]
export function dashPath(start:Point,i:Input,direction:DashDirection,range:number){
  const a=direction==='move'&&(i.x||i.y)?Math.atan2(i.y,i.x):
    i.aim+({move:0,aim:0,back:Math.PI,left:-Math.PI/2,right:Math.PI/2})[direction]
  const end=travel(start,a,range)
  const length=distance(start,end)
  return {end,length,cost:price(Math.round(length*1000)/1000)}
}
export const validInput=(i:Input)=>[i.x,i.y,i.aim].every(Number.isFinite) &&
  Math.abs(i.x)<=1 && Math.abs(i.y)<=1 && typeof i.dash==='boolean' && typeof i.fire==='boolean' &&
  (i.extra===undefined||typeof i.extra==='boolean')

const integer=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
export const slots=(s:Pick<Packet,'split'>)=>s.split?2:1
export const shotCount=(k:Kit)=>k.count*k.delays.length*slots(k)
export const shotCost=(k:Kit)=>k.power+Math.max(0,k.speed-18)+Math.max(0,k.radius-8)*2+
  (k.bounce?6:0)+(k.split?6:0)+(k.blast?10:0)+Math.ceil(Math.abs(k.curve)/30)
export const payloadCost=(k:Kit)=>k.action==='off'?0:k.action==='copy'?shotCost(k):k.force+(k.action==='orbit'?6:0)
export const abilityCost=(k:Kit)=>payloadCost(k)+(k.direction==='stay'?0:price(k.range))
export const abilityName=(k:Kit)=>k.action==='orbit'?'Дроны':k.action==='pulse'?'Импульс':k.action==='copy'?'Эхо':k.direction==='back'?'Отскок':'Рывок'

export function issue(k:Kit){
  if(shotCount(k)>MAX_SHOTS)return 'Слишком много снарядов. Уменьшите число стволов или волн.'
  if(k.power<shotCount(k))return 'Нужна мощность от '+shotCount(k)+' для такого числа снарядов.'
  if(shotCost(k)>100)return 'Залп дороже 100 энергии. Уменьшите мощность или снимите эффект.'
  if(k.direction==='stay'&&k.action==='off')return 'Выберите действие или добавьте перемещение.'
  if(abilityCost(k)>100)return 'Навык дороже 100 энергии. Сократите рывок или ослабьте залп.'
  return ''
}

export function validKit(k:Kit){
  return !!k&&typeof k.name==='string'&&k.name.trim().length>0&&k.name.length<=24&&
    integer(k.count,1,9)&&integer(k.spread,0,180)&&integer(k.range,80,240)&&
    ['move','back','aim','stay'].includes(k.direction)&&Array.isArray(k.delays)&&
    integer(k.delays.length,1,3)&&k.delays[0]===0&&
    k.delays.every((v,n)=>integer(v,n?k.delays[n-1]+1:0,45)) &&
    integer(k.power,12,60)&&integer(k.cooldown,12,60)&&
    ['fan','row','ring','manual'].includes(k.layout)&&
    Array.isArray(k.angles)&&k.angles.length<=9&&(k.layout!=='manual'||k.angles.length===k.count)&&
    k.angles.every(v=>integer(v,-180,180))&&
    integer(k.speed,10,26)&&integer(k.radius,5,13)&&integer(k.curve,-120,120)&&
    [k.bounce,k.split,k.blast].every(v=>typeof v==='boolean')&&
    ['off','pulse','copy','orbit'].includes(k.action)&&['start','end'].includes(k.origin)&&
    integer(k.wait,0,45)&&integer(k.force,12,48)&&!issue(k)
}

export function bearing(k:Kit,j:number){
  if(k.layout==='manual')return k.angles[j]
  if(k.layout==='ring')return ((j*360/k.count+180)%360)-180
  if(k.layout==='row'||k.count===1)return 0
  return k.spread*(j/(k.count-1)-.5)
}
export const divide=(power:number,n:number,i:number)=>Math.floor((i+1)*power/n)-Math.floor(i*power/n)
export function volley(k:Kit,aim:number):Wave[]{
  const n=k.count*k.delays.length
  return k.delays.map((delay,w)=>({
    delay,
    packets:Array.from({length:k.count},(_,j)=>({
      aim:aim+bearing(k,j)*Math.PI/180,power:divide(k.power,n,w*k.count+j),
      speed:k.speed,radius:k.radius,turn:k.curve*Math.PI/(180*SHOT_LIFE),
      bounces:k.bounce?2:0,split:k.split,blast:k.blast,
      side:k.layout==='row'?(j-(k.count-1)/2)*16:0
    }))
  }))
}

// Space uses the same emission system. A frozen anchor leaves the wave at
// the departure point, while unanchored waves follow the owner until launch.
export function payload(k:Kit,aim:number,start:Point):Wave[]{
  if(k.action==='off')return []
  const orbit=k.action==='orbit'
  const waves=k.action==='copy'?volley(k,aim):Array.from({length:orbit?3:1},(_,w)=>({
    delay:w*14,
    packets:Array.from({length:orbit?2:8},(_,j)=>({
      aim:orbit?aim:aim+j*Math.PI/4,power:divide(k.force,orbit?6:8,orbit?2*w+j:j),
      speed:orbit?19:14,radius:7,turn:0,bounces:0,split:false,blast:false,
      orbit:orbit?j:undefined
    }))
  }))
  return waves.map(w=>({...w,delay:w.delay+k.wait,anchor:k.origin==='start'?{...start}:undefined}))
}

function usage(waves:Wave[]){
  const count=waves.reduce((n,w)=>n+w.packets.reduce((m,b)=>m+slots(b),0),0)
  const future=waves.filter(w=>w.delay>0).length
  return {count,future}
}

// Show the same reservations as a simultaneous cast with full energy in open space.
export function comboWarning(k:Kit){
  if(shotCost(k)+abilityCost(k)>100)return 'Для одновременного запуска не хватит энергии'
  const {count,future}=usage([...volley(k,0),...payload(k,0,{x:0,y:0})])
  if(count>MAX_SHOTS)return 'Запускайте по очереди. Вместе больше '+MAX_SHOTS+' снарядов.'
  if(future>MAX_EVENTS)return 'Запускайте по очереди. В очереди максимум '+MAX_EVENTS+' волны.'
  return ''
}

export function plan(s:Snapshot,k:Kit,i:Input){
  let p=s.p,energy=s.energy,cool=s.cool,dashCool=s.dashCool,dashed=false,error=''
  const accepted:Wave[]=[]
  const result=()=>({p,energy,cool,dashCool,dashed,error,waves:accepted})
  if(!validInput(i)||!validKit(k))return {...result(),error:'Недопустимая заявка'}

  let active=s.active,pending=s.pending
  function commit(waves:Wave[],cost:number,action:string){
    const {count,future}=usage(waves)
    if(active+count>MAX_SHOTS||pending+future>MAX_EVENTS){error='Лимит залпа';return false}
    if(cost>energy){error=action+' · нужно '+cost+' энергии';return false}
    active+=count;pending+=future;energy-=cost
    accepted.push(...waves)
    return true
  }
  const moving=!!(i.x||i.y)
  const dir=moving?Math.atan2(i.y,i.x):i.aim
  if(i.dash&&!s.held){
    const stationary=k.direction==='stay'
    const {end,length,cost}=k.direction==='stay'?{end:p,length:0,cost:0}:dashPath(p,i,k.direction,k.range)
    if(dashCool)error=k.action==='off'?'Рывок заряжается':'Навык заряжается'
    else if(!stationary&&length<1)error='На пути стена'
    else if(commit(payload(k,i.aim,p),cost+payloadCost(k),abilityName(k))){
      p=end;dashCool=SKILL_COOLDOWN;dashed=!stationary
    }
  }
  if(moving&&!dashed){
    const length=WALK*(s.pace??1)*Math.min(1,Math.hypot(i.x,i.y))
    p=travel(s.p,dir,length,s.size)
    if(distance(s.p,p)<length-.02&&i.x&&i.y){
      const target=along(s.p,dir,length)
      const other={x:target.x,y:s.p.y}
      const horizontal=travel(s.p,angle(s.p,other),Math.abs(target.x-s.p.x),s.size)
      const vertical=travel(s.p,Math.sign(i.y)*Math.PI/2,Math.abs(target.y-s.p.y),s.size)
      p=distance(s.p,horizontal)>distance(s.p,vertical)?horizontal:vertical
    }
  }
  if(i.fire&&!cool&&commit(volley(k,i.aim),shotCost(k),'Залп'))cool=k.cooldown
  return result()
}
