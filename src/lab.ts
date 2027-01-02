import {HZ,MAX_SHOTS,SKILL_COOLDOWN,dashDirections,dashPath,divide,price,slots,type DashDirection,type Input} from './abilities.ts'
import {along,angle,clamp,distance,obstruction,R,travel,valid,type Point} from './map.ts'
import {size,weight} from './giant.ts'
import {spawn,type Shot} from './flight.ts'
import type {World,Hero,Effect} from './world.ts'

export type Trigger='press'|'hold'|'release'|'tick'|'hit'
// Buttons pressed together act in this order. Like the arena, a skill goes before the gun.
export const labKeys=['Space','E','LMB'] as const
export type LabKey=typeof labKeys[number]
// alive and gone name a round of the author that must be, or must not be, on the field when
// the event begins. A command has at most one of them.
export type Guard={after?:number,near?:number,alive?:string,gone?:string}
type Instruction={event:Trigger,key?:LabKey,line:number,handle:string} & Guard & (
  {op:'dash',direction:DashDirection,range:number} |
  {op:'create',speed:number,energy:number,angle?:number,bounces?:number} |
  {op:'charge',rate:number} |
  {op:'launch',speed:number} |
  {op:'turn',rate:number,nearest?:number,incoming?:boolean,home?:boolean} |
  {op:'field',size:number,mode:'absorb'|'reflect'} |
  {op:'shoot',power:number,interval:number} |
  {op:'push',reach:number,force:number} |
  {op:'slow',percent:number,time:number} |
  {op:'poison'|'drain',amount:number} |
  {op:'stop'|'burst'|'jump'} |
  {op:'split',count:number,spread:number}
)
export const VERSION=12
export type Program={version:typeof VERSION,ops:Instruction[]}
export type LabState={
  program:Program,down:boolean,spaceDown:boolean,extraDown:boolean,notice:string,error:string,armed:boolean,blocked:number,
  // Energy of the last action and of the whole life of this state.
  spent:number,used:number,
  // Commands that worked in the last step, by their place in the program. Only the range asks for them.
  ran?:number[]
}
export const labStarts=[{x:-145,y:40},{x:205,y:40},{x:50,y:212},{x:23,y:-110}]
export const MAX_OPS=16
export const limits={speed:[80,900],energy:[1,100],rate:[0,720],angle:[-180,180],bounces:[0,5],reach:[16,220],force:[-200,200],count:[2,MAX_SHOTS],spread:[0,360],
  range:[40,240],charge:[5,80],
  percent:[10,60],time:[200,2000],amount:[1,40],
  after:[0,Math.floor((4*HZ-1)*1000/HZ)],radius:[1,320],size:[16,110],power:[1,40],interval:[150,4000]} as const
const rad=Math.PI/180
// Inertia. A round at speed v turns at most GRIP/v degrees per second, so a fast
// homing shot flies a wide arc and can be dodged. Slow and stopped objects are free.
export const GRIP=60000
// A burst goes off 0.15 s after the command. Without the pause a sensor turns any
// fast round into one with a 116 unit body, and no other program had an answer.
// Touching a hero is an ordinary hit and needs no fuse.
export const FUSE=9
// Speed takes strength too. Above CALM units per second the pull and the shield shrink
// in proportion, or one round could strike, drag its target and cover itself at once.
export const CALM=250
export const calm=(speed:number)=>Math.min(1,CALM/(speed*HZ))
export const turnRate=(rate:number,speed:number)=>speed*HZ*rate>GRIP?GRIP/(speed*HZ):rate

// A bounce costs the hero as much as in a kit. A push takes 1 energy of the object for
// every 20 units of forced way. All pushes together stay slower than a walking
// hero (4.7 per step), so it is always possible to walk away.
// Fields are checked against every foreign round, so their number is limited too.
export const MAX_FIELDS=8
export const BOUNCE_COST=3,PUSH_UNITS=20,PUSH_LIMIT=3.5

// A hit pays for its effects with its own damage. A slow costs 1 energy for every
// 5000 percent-milliseconds, 8 for 40% during a second. Every 2 energy of poison
// become 3 damage, but slowly: each attacker drips DOSE every DRIP steps, so more
// poison lasts longer, never hurts faster and leaves the last point of health.
export const SLOW_UNITS=5000,DRIP=15,DOSE=5,MAX_POISON=60
export const slowCost=(op:{percent:number,time:number})=>Math.ceil(op.percent*op.time/SLOW_UNITS)
export const venom=(amount:number)=>Math.floor(amount*3/2)
// The strongest slow wins, of equal ones the longest. Pushes weaken by the same
// share, so a slowed hero can still walk out of any number of wells.
export type Slow=[percent:number,steps:number]
export const stronger=(a:Slow|undefined,b:Slow)=>a&&(a[0]>b[0]||a[0]===b[0]&&a[1]>=b[1])?a:b
export const pace=(h:{slow?:Slow})=>h.slow?(100-h.slow[0])/100:1

// Radius of a created round. Its fragments and bullets are smaller.
export const BODY=9
export const CHARGE_REACH=120,LAUNCH_UNITS=100
// The hero takes the place of his round. Nothing on the way stops or hits him, so it
// costs more than a dash of the same length. Both share one cooldown.
export const JUMP_COST=10,JUMP_WAIT=15
// Count visible steps before arrival, including a fresh warning when a round
// stops or relaunches. Remaining life uses the same clock in prediction and in the preview.
export const lifetime=4*HZ
export const jumpWait=(s:Shot)=>Math.max(0,JUMP_WAIT-(s.stopLife??lifetime)+s.life)
export const jumpCost=(length:number)=>price(Math.round(length*1000)/1000)+JUMP_COST
// A round fits where a hero does not. Look along its course for the nearest free place.
export function berth({p,aim}:{p:Point,aim:number}){
  for(let d=0;d<=48;d+=4)for(const side of [-d,d]){
    const spot=along(p,aim,side)
    if(valid(spot))return spot
  }
}
export const launchCost=(op:{energy:number,bounces?:number})=>op.energy+(op.bounces??0)*BOUNCE_COST

export function checkOp(op:Instruction){
  const check=(key:keyof typeof limits,value:number)=>{
    const [min,max]=limits[key]
    return Number.isInteger(value)&&value>=min&&value<=max?'':key+' — целое число от '+min+' до '+max
  }
  if(!['press','hold','release','tick','hit'].includes(op.event)||typeof op.handle!=='string'||!op.handle||op.handle.length>32)
    return 'Неизвестное событие или имя снаряда'
  const own=op.event==='tick'||op.event==='hit'
  if((!own||op.key!==undefined)&&!labKeys.includes(op.key!))return 'Нужна клавиша LMB, Space или E'
  if(own&&op.op==='create')return 'Создавать снаряды можно только по вводу'
  if(op.op==='charge'&&op.event!=='hold')return 'Заряжать снаряд можно только в on.hold'
  if(op.op==='launch'&&own)return 'Запуск доступен только в on.press, on.hold и on.release'
  if(op.event==='hit'&&!['slow','poison','drain','split','burst'].includes(op.op))return 'В on.hit доступны slow, poison, drain, split и burst'
  if(op.event!=='hit'&&['slow','poison','drain'].includes(op.op))return op.op+' доступен только в on.hit'
  if(!own&&(op.after!==undefined||op.near!==undefined))return 'Условия age и near доступны в on.tick и on.hit'
  for(const name of [op.alive,op.gone])if(name!==undefined){
    if(own)return 'Условие alive доступно в on.press, on.hold и on.release'
    if(typeof name!=='string'||!name||name.length>32)return 'Неизвестное имя снаряда в условии'
  }
  if(op.alive!==undefined&&op.gone!==undefined)return 'У команды может быть одно условие alive'
  if(op.event==='hit'&&op.near!==undefined)return 'В on.hit цель уже рядом, доступно только условие age'
  const guardIssue=(op.after!==undefined&&check('after',op.after))||(op.near!==undefined&&check('radius',op.near))
  if(guardIssue)return guardIssue
  switch(op.op){
    case 'dash':
      if(op.handle!=='self'||(op.event!=='press'&&op.event!=='release'))return 'Рывок доступен только при нажатии или отпускании'
      return dashDirections.includes(op.direction)?check('range',op.range):'Неизвестное направление рывка'
    case 'create':return check('speed',op.speed)||check('energy',op.energy)||(op.angle===undefined?'':check('angle',op.angle))||
      (op.bounces===undefined?'':check('bounces',op.bounces))
    case 'charge':return check('charge',op.rate)
    case 'launch':return check('speed',op.speed)
    case 'turn':return check('rate',op.rate)||(op.nearest===undefined?'':check('radius',op.nearest))
    case 'field':return check('size',op.size)||(['absorb','reflect'].includes(op.mode)?'':'Выберите absorb или reflect')
    case 'shoot':return check('power',op.power)||check('interval',op.interval)
    case 'push':return check('reach',op.reach)||check('force',op.force)
    case 'slow':return check('percent',op.percent)||check('time',op.time)
    case 'poison':case 'drain':return check('amount',op.amount)
    case 'jump':return op.event==='press'||op.event==='release'?'':'Прыжок доступен только при нажатии или отпускании'
    case 'stop':case 'burst':return ''
    case 'split':return check('count',op.count)||check('spread',op.spread)
    default:return 'Неизвестная операция'
  }
}

const fields:Record<string,string[]>={dash:['direction','range'],create:['speed','energy','angle','bounces'],turn:['rate','nearest','incoming','home'],
  charge:['rate'],launch:['speed'],field:['size','mode'],shoot:['power','interval'],push:['reach','force'],
  slow:['percent','time'],poison:['amount'],drain:['amount'],stop:[],burst:[],jump:[],split:['count','spread']}

// Accept a program built outside the editor. Known fields are copied one by one,
// so nothing else from the data reaches the simulation. Returns a reason on failure.
export function readProgram(value:unknown):Program|string{
  const data=value as {version?:unknown,ops?:unknown}|null
  if(!data||typeof data!=='object'||data.version!==VERSION||!Array.isArray(data.ops))return 'Нужна программа версии '+VERSION
  if(!data.ops.length||data.ops.length>MAX_OPS)return 'Нужно от 1 до '+MAX_OPS+' команд'
  const ops:Instruction[]=[]
  for(const raw of data.ops as Record<string,unknown>[]){
    const own=raw&&typeof raw==='object'&&typeof raw.op==='string'&&Object.hasOwn(fields,raw.op)?fields[raw.op]:undefined
    if(!own||!Number.isInteger(raw.line)||(raw.line as number)<1)return 'Неизвестная команда'
    const op={} as Record<string,unknown>
    for(const key of ['event','line','op','handle',...own,'key','after','near','alive','gone'])if(raw[key]!==undefined)op[key]=raw[key]
    if(op.incoming!==undefined&&typeof op.incoming!=='boolean')return 'Строка '+raw.line+' · Неизвестный поиск цели'
    if(op.home!==undefined&&(op.home!==true||op.nearest!==undefined))return 'Строка '+raw.line+' · Выберите одну цель поворота'
    const known=op as unknown as Instruction,issue=checkOp(known)
    if(issue)return 'Строка '+raw.line+' · '+issue
    ops.push(known)
  }
  if(!ops.some(op=>op.op==='create'||op.op==='dash'))return 'Добавьте создание снаряда или рывок'
  const lost=orphan(ops)??late(ops)
  return lost?'Строка '+lost.line+' · '+lost.reason:{version:VERSION,ops}
}

// Input commands and conditions need a round that somebody creates.
export function orphan(ops:Instruction[]){
  const made=new Set(ops.filter(op=>op.op==='create').map(op=>op.handle))
  for(const op of ops){
    if(op.event==='tick'||op.event==='hit')continue
    const name=[op.op==='dash'?undefined:op.handle,watched(op)].find(n=>n!==undefined&&!made.has(n))
    if(name!==undefined)return {line:op.line,reason:'Нет создания снаряда '+name}
  }
}
export const watched=(op:Guard)=>op.alive??op.gone
// After these commands the name means another round or none at all.
export const renames=(op:Instruction,name:string)=>op.handle===name&&['create','split','burst','jump'].includes(op.op)
export const LATE='Проверьте alive до команд, которые создают или убирают этот снаряд. Для второго случая есть else.'
// Conditions are checked once, when the event begins. Text that checks a round after
// changing it would promise something else. Neighbours that watch one round are an if with else.
function late(ops:Instruction[]){
  const near=(a:Instruction,b?:Instruction)=>b&&a.event===b.event&&a.key===b.key
  for(const [i,op] of ops.entries()){
    const name=watched(op)
    if(name===undefined)continue
    let first=i
    while(near(op,ops[first-1])&&watched(ops[first-1])===name)first--
    if(ops.slice(0,first).some(o=>near(op,o)&&renames(o,name)))return {line:op.line,reason:LATE}
  }
}
// The names the author's commands can reach right now.
export const live=(shots:Shot[],owner:number)=>new Set(shots.flatMap(s=>s.owner===owner&&s.handle!==undefined?[s.handle]:[]))
const met=(op:Guard,names:ReadonlySet<string>)=>op.alive!==undefined?names.has(op.alive):op.gone===undefined||!names.has(op.gone)

// What all programs see in one step. With live positions a hero would react to the
// dash of a smaller ID at once and to the dash of a larger one a step later.
export type Seen={heroes:{id:number,p:Point,pace:number,size:number}[],shots:Shot[],moves:Map<number,Point>}
export const look=(w:World):Seen=>({heroes:w.heroes.filter(h=>!h.dead&&!h.shield).map(h=>({id:h.id,p:h.p,pace:pace(h)*weight(h),size:size(h)})),shots:[...w.shots],moves:new Map()})

// Only visible enemy positions enter the targeting calculation. Heroes are sorted
// by ID in step(), so equal distances always resolve to the same target.
function scan(seen:Seen,s:Shot,radius:number,incoming=false){
  if(!s.scans){
    if(s.power<=1)return false
    s.power--
    s.scans=15
  }
  s.scans--
  let target:Point|undefined,best=radius
  // A sensor feels the side of a big body, not its middle.
  function consider(p:Point,extra=0){
    const d=Math.max(0,distance(s.p,p)-extra)
    if(d>best||(target&&d===best)||obstruction(s.p,p,0)!==Infinity)return
    best=d
    target={...p}
  }
  if(incoming){
    for(const b of seen.shots)if(b.owner!==s.owner)consider(b.p)
  }else{
    for(const h of seen.heroes)if(h.id!==s.owner)consider(h.p,h.size-R)
  }
  s.sensor={radius,target}
  return true
}

// Pushes of all objects add up first, so their order changes nothing.
export function shove(w:World,{moves}:Seen){
  const dashed=new Set(w.effects.filter(e=>e.kind==='dash'||e.kind==='jump').map(e=>e.id))
  for(const h of w.heroes){
    const m=moves.get(h.id)
    // Hits are checked along prev → p, so nothing may bend the line of a dash.
    if(!m||!m.x&&!m.y||dashed.has(h.id))continue
    h.p=travel(h.p,Math.atan2(m.y,m.x),Math.min(PUSH_LIMIT*pace(h)*weight(h),Math.hypot(m.x,m.y)),size(h))
  }
}

// Energy of the hero that one press, hold step or release can ask for at most.
// With the names on the field only the commands that would run now count.
export function actionCost(program:Program,key:LabKey,names?:ReadonlySet<string>){
  const costs=(['press','hold','release'] as const).map(event=>{
    let sum=0
    // Of an if and its else only one runs.
    const pairs=new Map<string,[number,number]>()
    for(const op of program.ops){
      if(op.key!==key||op.event!==event||names&&!met(op,names))continue
      const cost=op.op==='create'?launchCost(op):op.op==='charge'?Math.ceil(op.rate/HZ):
        op.op==='dash'?price(op.range):op.op==='jump'?JUMP_COST:0,name=watched(op)
      if(name===undefined){sum+=cost;continue}
      const pair=pairs.get(name)??[0,0]
      pair[Number(op.gone!==undefined)]+=cost
      pairs.set(name,pair)
    }
    return [...pairs.values()].reduce((n,pair)=>n+Math.max(...pair),sum)
  })
  return Math.max(...costs)
}

function trigger(down:boolean,wasDown:boolean){
  return down?(wasDown?'hold':'press'):wasDown?'release':null
}

export function dashPreview(program:Program,start:Point,input:Input,shots:Shot[]=[],held=false,key:LabKey='Space'){
  // A button that is already down can only be released, and that may be another move.
  const names=live(shots,0)
  const moves=program.ops.filter(op=>(op.op==='dash'||op.op==='jump')&&op.key===key&&met(op,names))
  const action=moves.find(op=>op.event===(held?'release':'press'))??moves[0]
  if(!action)return
  let path,wait=0
  if(action.op==='dash')path=dashPath(start,input,action.direction,action.range)
  else{
    const shot=shots.find(s=>!s.owner&&s.handle===action.handle),end=shot&&berth(shot)
    if(!shot||!end)return
    const length=distance(start,end)
    path={end,length,cost:jumpCost(length)}
    wait=jumpWait(shot)
  }
  let total=path.cost
  for(const op of program.ops){
    if(op.key===key&&op.event===action.event&&op.op==='create'&&met(op,names))total+=launchCost(op)
  }
  return {...path,total,wait}
}

// One circle on the field shows where the hero would land. A button that is held down goes
// first, otherwise Space does.
export function nextMove({program,spaceDown,extraDown}:LabState,start:Point,input:Input,shots:Shot[]){
  const space=()=>dashPreview(program,start,input,shots,spaceDown),extra=()=>dashPreview(program,start,input,shots,extraDown,'E')
  return extraDown&&!spaceDown?extra()??space():space()??extra()
}

export function runLab(w:World,lab:LabState,me:Hero,input:Input,oldCount:number,seen=look(w)){
  const {program}=lab
  const actions={Space:trigger(input.dash,!input.cancelHeld&&lab.spaceDown),E:trigger(!!input.extra,!input.cancelHeld&&lab.extraDown),
    LMB:trigger(input.fire,!input.cancelHeld&&lab.down)}
  if(lab.ran)lab.ran.length=0
  lab.down=input.fire
  lab.spaceDown=input.dash
  lab.extraDown=!!input.extra
  if(me.dead)return
  if(program.version!==VERSION||program.ops.length>MAX_OPS){lab.error='Строка 1 · Недопустимая программа';return}
  if(program.ops.some(op=>op.event!=='tick'&&op.key&&actions[op.key]==='press')){
    lab.spent=0;lab.error='';lab.notice=''
  }
  for(const shot of w.shots)if(shot.owner===me.id&&shot.born!==undefined){delete shot.sensor;delete shot.push}
  // Each control has its own transaction.
  for(const key of labKeys){
    if(!actions[key])continue
    const names=live(w.shots,me.id)
    const active=program.ops.filter(op=>op.event===actions[key]&&op.key===key&&met(op,names))
    if(active.length)oldCount=commit(w,lab,me,input,active,oldCount,seen)??oldCount
  }
  const tick=program.ops.filter(op=>op.event==='tick')
  if(tick.length){
    // Iterate the original references once. Rebinding a JS variable only changes
    // which shot receives mouse events. Older shots keep their own clocks.
    for(const shot of w.shots){
      if(shot.owner!==me.id||shot.born===undefined)continue
      const active=tick.filter(op=>op.key===undefined||op.key===shot.originKey)
      if(active.length)oldCount=commit(w,lab,me,input,active,oldCount,seen,shot)??oldCount
    }
  }
  return oldCount
}

const bearing=(i:number,count:number,spread:number)=>(spread===360?i*360/count:spread*(i/(count-1)-.5))*rad
const shard=(s:Shot,p:Point,aim:number,power:number):Shot=>({owner:s.owner,p,aim,power,
  life:Math.min(s.life,HZ),radius:5,speed:9,turn:0,bounces:0,split:false,blast:false})

// What a round leaves in its target. power is the damage that remains.
export type Landing={power:number,blast:boolean,shards:Shot[],slow?:Slow,poison:number,drain:number}
// A created round has met a hero at p, flying along aim. Like any other event the
// handler works as a whole: without energy or room the round is an ordinary hit.
// used is the number of slots the owner holds, this round included.
export function land(w:World,lab:LabState,s:Shot,victim:number,p:Point,aim:number,used:number):Landing|undefined{
  const fail=(line:number,reason:string)=>{lab.error='Строка '+line+' · '+reason;return undefined}
  const out:Landing={power:s.power,blast:false,shards:[],poison:0,drain:0},ran:number[]=[]
  for(const op of lab.program.ops){
    if(op.event!=='hit'||op.key!==undefined&&op.key!==s.originKey)continue
    const {line}=op,issue=checkOp(op)
    if(issue)return fail(line,issue)
    if(op.after!==undefined&&(w.tick-s.born!)*1000<op.after*HZ)continue
    ran.push(lab.program.ops.indexOf(op))
    const cost=op.op==='slow'?slowCost(op):op.op==='poison'||op.op==='drain'?op.amount:op.op==='burst'?4:op.op==='split'?op.count:0
    if(out.power<=cost)return fail(line,'При попадании нужно минимум '+(cost+1)+' энергии, осталось '+out.power)
    if(op.op==='split'){
      const {count,spread}=op
      if(used-1+count>MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
      // The target keeps one share, the others fly on through it.
      const whole=out.power
      out.power=divide(whole,count+1,0)
      for(let i=0;i<count;i++)out.shards.push({...shard(s,p,aim+bearing(i,count,spread),divide(whole,count+1,i+1)),skip:victim})
      break
    }
    out.power-=cost
    if(op.op==='slow')out.slow=stronger(out.slow,[op.percent,Math.ceil(op.time*HZ/1000)])
    else if(op.op==='poison')out.poison+=venom(op.amount)
    else if(op.op==='drain')out.drain+=op.amount
    else{out.blast=true;break}
  }
  if(!ran.length)return
  lab.ran?.push(...ran)
  lab.notice='Попадание · урон '+out.power+(out.slow?' · замедление '+out.slow[0]+'%':'')+(out.poison?' · яд '+out.poison:'')+
    (out.drain?' · кража '+out.drain:'')+(out.shards.length?' · осколков '+out.shards.length:'')
  return out
}

// Each input event or per-projectile tick is atomic. Existing shots stay before
// newly spawned ones for swept collision tests.
function commit(w:World,lab:LabState,me:Hero,input:Input,active:Instruction[],oldCount:number,seen:Seen,target?:Shot){
  const fail=(line:number,reason:string)=>{lab.error='Строка '+line+' · '+reason}
  let energy=me.energy,notice=lab.notice,paused=''
  // A successful dash replaces the walking step. On failure keep normal movement.
  let dashCool=me.dashCool
  let position=!dashCool&&active.some(op=>op.op==='dash'||op.op==='jump')?me.prev:me.p,jumped=false,{aim}=input
  const instance=target?{...target}:undefined
  const shots=w.shots.slice()
  const effects:Effect[]=[],moves:[number,Point][]=[],ran:number[]=[]
  const reserved=w.queue.filter(e=>e.owner===me.id).flatMap(e=>e.packets).reduce((n,s)=>n+slots(s),0)
  // Only this owner's objects can change. A tick can edit just its own instance.
  let used=reserved
  for(let i=0;i<shots.length;i++){
    const s=shots[i]
    if(s.owner!==me.id)continue
    used+=slots(s)
    if(!target)shots[i]={...s}
    else if(s===target)shots[i]=instance!
  }
  for(const op of active){
    const {line,handle}=op,issue=checkOp(op)
    const did=()=>{ran.push(lab.program.ops.indexOf(op))}
    if(issue)return fail(line,issue)
    if(op.op==='dash'){
      if(dashCool)return fail(line,'Рывок заряжается')
      const {end,length,cost}=dashPath(position,input,op.direction,op.range)
      if(length<1)return fail(line,'На пути стена')
      if(energy<cost)return fail(line,'На рывок нужно '+cost+' энергии, доступно '+Math.floor(energy))
      energy-=cost
      dashCool=SKILL_COOLDOWN
      effects.push({kind:'dash',id:me.id,p:position,end})
      position=end
      notice='Рывок на '+Math.round(length)+' · −'+cost+' энергии'
      did()
      continue
    }
    const s=instance??shots.find(b=>b.owner===me.id&&b.handle===handle)
    if(op.op==='jump'){
      if(dashCool)return fail(line,'Прыжок заряжается')
      if(!s)return fail(line,'Снаряда '+handle+' нет на поле')
      const wait=jumpWait(s)
      if(wait)return fail(line,'До прыжка ещё '+(wait/HZ).toFixed(2).replace('.',',')+' с')
      const end=berth(s)
      if(!end)return fail(line,'Рядом со снарядом нет места')
      const cost=jumpCost(distance(position,end))
      if(energy<cost)return fail(line,'На прыжок нужно '+cost+' энергии, доступно '+Math.floor(energy))
      energy-=cost
      dashCool=SKILL_COOLDOWN
      const index=shots.indexOf(s)
      if(index<oldCount)oldCount--
      shots.splice(index,1)
      used--
      effects.push({kind:'jump',id:me.id,p:position,end})
      position=end
      jumped=true
      // From the new place the cursor lies in another direction.
      if(input.cursor&&distance(end,input.cursor)>1)aim=angle(end,input.cursor)
      notice='Прыжок к снаряду · −'+cost+' энергии'
      did()
      continue
    }
    if(op.op==='create'){
      if(used>=MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
      const cost=launchCost(op)
      if(energy<cost)return fail(line,'Нужно '+cost+' энергии, доступно '+Math.floor(energy))
      energy-=cost
      used++
      if(s)delete s.handle
      const shot=spawn({aim:aim+(op.angle??0)*rad,power:op.energy,speed:op.speed/HZ,radius:BODY,
        turn:0,bounces:op.bounces??0,blast:false,split:false},position,me.id,w.tick)
      shot.life=lifetime
      shot.born=w.tick
      shot.originKey=op.key
      shot.handle=handle
      shots.push(shot)
      effects.push({kind:'shot',id:me.id,p:position,aim:shot.aim})
      notice='Запуск · −'+cost+' энергии'
      did()
    }else if(s){
      if(op.after!==undefined&&(s.born===undefined||(w.tick-s.born)*1000<op.after*HZ))continue
      if(op.near!==undefined){
        if(!scan(seen,s,op.near))return fail(line,'Не хватает энергии на сенсор')
        if(!s.sensor?.target)continue
      }
      if(op.op==='charge'){
        // One transfer per round and step, even with both keys held. Count in
        // sixtieths so only whole points change hands and no rounding drifts.
        if(s.chargedAt===w.tick)continue
        if(s.power>=limits.energy[1]){paused='Снаряд полностью заряжен';continue}
        if(energy<1){paused='Для зарядки нужна энергия героя';continue}
        // A flying mirror could otherwise keep feeding all the way to its target.
        if(distance(position,s.p)>(s.speed?R:CHARGE_REACH)){paused='Слишком далеко для зарядки';continue}
        if(obstruction(position,s.p,0)!==Infinity){paused='Зарядке мешает стена';continue}
        const total=(s.charge??0)+op.rate
        const gain=Math.min(Math.floor(total/HZ),Math.floor(energy),limits.energy[1]-s.power)
        s.charge=total%HZ
        s.chargedAt=w.tick
        s.power+=gain
        energy-=gain
        notice='Заряд · '+s.power+' из '+limits.energy[1]
      }else if(op.op==='launch'){
        if(s.speed===op.speed/HZ)continue
        const cost=Math.ceil(op.speed/LAUNCH_UNITS)
        if(s.power<=cost)return fail(line,'Для запуска нужно минимум '+(cost+1)+' энергии снаряда')
        const {cursor}=input
        if(cursor&&(!Number.isFinite(cursor.x)||!Number.isFinite(cursor.y)))return fail(line,'Нужны координаты прицела')
        s.aim=cursor&&distance(s.p,cursor)>.001?angle(s.p,cursor):aim
        s.power-=cost
        s.speed=op.speed/HZ
        s.stopLife=s.life
        effects.push({kind:'shot',id:me.id,p:s.p,aim:s.aim})
        notice='Запуск · −'+cost+' энергии снаряда'
      }else if(op.op==='field'){
        if(s.field){
          if(s.field.radius!==op.size||s.field.mode!==op.mode)return fail(line,'У снаряда уже есть другое поле')
          continue
        }
        if(shots.filter(b=>b.owner===me.id&&b.field).length>=MAX_FIELDS)return fail(line,'Не больше '+MAX_FIELDS+' полей одновременно')
        const cost=Math.ceil(op.size/20)
        if(s.power<=cost)return fail(line,'Для поля нужно минимум '+(cost+1)+' энергии')
        s.field={radius:op.size,mode:op.mode,line}
        s.power-=cost
        notice=op.mode==='reflect'?'Отражение включено':'Поглощение включено'
      }else if(op.op==='shoot'){
        if(w.tick<(s.nextShot??0))continue
        if(used>=MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
        if(s.power<=op.power)return fail(line,'Для выстрела нужно минимум '+(op.power+1)+' энергии объекта')
        s.power-=op.power
        s.nextShot=w.tick+Math.ceil(op.interval*HZ/1000)
        used++
        shots.push(spawn({aim:s.aim,power:op.power,speed:12,radius:5,turn:0,bounces:0,
          split:false,blast:false},s.p,s.owner,w.tick))
        effects.push({kind:'shot',id:s.owner,p:s.p,aim:s.aim})
        notice='Выстрел объекта · −'+op.power+' энергии'
      }else if(op.op==='push'){
        s.push={reach:op.reach,force:op.force}
        const step=Math.abs(op.force)/HZ*calm(s.speed)
        let way=s.pushed??0
        for(const h of seen.heroes){
          const d=distance(s.p,h.p)
          if(h.id===s.owner||d>op.reach||!step||obstruction(s.p,h.p,0)!==Infinity)continue
          // Pull no further than to the center itself.
          const a=d>.01?angle(s.p,h.p):s.aim,far=step*h.pace
          const to=op.force<0?travel(h.p,a+Math.PI,Math.min(far,d)):travel(h.p,a,far)
          moves.push([h.id,{x:to.x-h.p.x,y:to.y-h.p.y}])
          // A hero held by a wall costs nothing.
          way+=distance(h.p,to)
        }
        const cost=Math.floor((way+1e-8)/PUSH_UNITS)
        if(s.power<=cost)return fail(line,'На притяжение не осталось энергии снаряда')
        s.power-=cost
        s.pushed=way-cost*PUSH_UNITS
      }else if(op.op==='stop'){
        if(!s.speed)continue
        const cost=Math.ceil(s.speed*HZ/300)
        if(s.power<=cost)return fail(line,'Не хватает энергии на торможение')
        s.power-=cost
        s.speed=0
        s.stopLife=s.life
        notice='Снаряд остановлен · торможение −'+cost
      }else if(op.op==='burst'){
        if(s.power<=4)return fail(line,'Для взрыва нужно минимум 5 энергии')
        s.power-=4
        s.speed=0
        s.life=FUSE
        s.blast=true
        // It is an ordinary round from now on and neither looks around nor pulls.
        for(const key of ['handle','born','charge','chargedAt','push','sensor'] as const)delete s[key]
        notice='Взрыв · мощность '+s.power
        if(instance){did();break}
      }else if(op.op==='turn'){
        // position already includes a dash made earlier in this event.
        let cursor=op.home?position:input.cursor
        if(op.nearest!==undefined){
          if(!scan(seen,s,op.nearest,op.incoming))return fail(line,'Не хватает энергии на сенсор')
          cursor=s.sensor?.target
          if(!cursor)continue
        }
        if(!cursor||!Number.isFinite(cursor.x)||!Number.isFinite(cursor.y))return fail(line,'Нужны координаты прицела')
        if(distance(s.p,cursor)<.001)continue
        // All turns of one step share the limit, so a repeated command gives nothing.
        const done=s.steered?.[0]===w.tick?s.steered[1]:0
        const delta=angle(s.p,cursor)-s.aim,limit=Math.max(0,turnRate(op.rate,s.speed)/HZ-done)*rad
        const turn=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-limit,limit)
        const degrees=(s.turned??0)+Math.abs(turn)/rad
        const cost=Math.floor((degrees+1e-8)/30)
        if(s.power<=cost)return fail(line,'На поворот не осталось энергии снаряда')
        s.power-=cost
        s.turned=degrees-cost*30
        s.steered=[w.tick,done+Math.abs(turn)/rad]
        s.aim+=turn
      }else if(op.op==='split'){
        const {count,spread}=op
        if(used-1+count>MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
        if(s.power<count)return fail(line,'Для '+count+' осколков нужно '+count+' энергии, осталось '+s.power)
        const index=shots.indexOf(s)
        if(index<oldCount)oldCount--
        shots.splice(index,1)
        used+=count-1
        for(let i=0;i<count;i++)shots.push(shard(s,s.p,s.aim+bearing(i,count,spread),divide(s.power,count,i)))
        effects.push({kind:'split',id:me.id,p:s.p})
        notice='Осколков — '+count+' · суммарный урон '+s.power
        if(instance){did();break}
      }
      did()
    }
  }
  lab.ran?.push(...ran)
  const spent=me.energy-energy
  if(dashCool!==me.dashCool&&active.some(op=>op.op==='create')){
    notice='Рывок и запуск · всего −'+spent+' энергии'
  }
  lab.spent+=spent
  lab.used+=spent
  lab.notice=paused||notice
  me.energy=energy
  me.p=position
  // He was never between the two places.
  if(jumped)me.prev=position
  me.dashCool=dashCool
  w.shots=shots
  // Firing ends the protection after a respawn, for drones as well.
  if(effects.some(e=>e.kind==='shot'))me.shield=0
  w.effects.push(...effects)
  for(const [id,m] of moves){
    const sum=seen.moves.get(id)??{x:0,y:0}
    seen.moves.set(id,{x:sum.x+m.x,y:sum.y+m.y})
  }
  return oldCount
}
