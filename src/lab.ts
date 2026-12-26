import {HZ,MAX_SHOTS,divide,slots,type Input} from './abilities.ts'
import {angle,clamp,distance} from './map.ts'
import {spawn,type Shot} from './flight.ts'
import type {World,Effect} from './world.ts'

export type Trigger='press'|'hold'|'release'
type Instruction={event:Trigger,line:number,handle:string} & (
  {op:'create',speed:number,energy:number} |
  {op:'turn',rate:number} |
  {op:'split',count:number,spread:number}
)
export type Program={version:1,ops:Instruction[]}
export type LabState={
  program:Program,down:boolean,spent:number,notice:string,error:string
}
export const labStarts=[{x:-145,y:40},{x:205,y:40},{x:50,y:212},{x:23,y:-110}]
export const MAX_OPS=16
export const limits={speed:[80,900],energy:[1,100],rate:[0,720],count:[2,MAX_SHOTS],spread:[0,360]} as const
const rad=Math.PI/180

export function checkOp(op:Instruction){
  const check=(key:keyof typeof limits,value:number)=>{
    const [min,max]=limits[key]
    return Number.isInteger(value)&&value>=min&&value<=max?'':key+' — целое число от '+min+' до '+max
  }
  if(!['press','hold','release'].includes(op.event)||typeof op.handle!=='string'||!op.handle||op.handle.length>32)
    return 'Неизвестное событие или имя снаряда'
  switch(op.op){
    case 'create':return check('speed',op.speed)||check('energy',op.energy)
    case 'turn':return check('rate',op.rate)
    case 'split':return check('count',op.count)||check('spread',op.spread)
    default:return 'Неизвестная операция'
  }
}

// Work on copies. A rejected event cannot spend energy or leave half a volley.
// Existing shots stay before newly spawned ones for swept collision tests.
export function runLab(w:World,lab:LabState,input:Input){
  const me=w.heroes[0],{program}=lab
  const event=input.fire?(lab.down?'hold':'press'):lab.down?'release':null
  lab.down=input.fire
  if(!event||me.dead)return
  if(event==='press'){lab.spent=0;lab.error='';lab.notice=''}
  const fail=(line:number,reason:string)=>{lab.error='Строка '+line+' · '+reason}
  if(program.version!==1||program.ops.length>MAX_OPS)return fail(1,'Недопустимая программа')
  if(!Number.isFinite(input.cursor?.x)||!Number.isFinite(input.cursor?.y))return fail(1,'Нужны координаты прицела')
  const active=program.ops.filter(op=>op.event===event)
  if(!active.length)return
  let energy=me.energy,notice=lab.notice
  const shots=w.shots.map(s=>({...s}))
  let oldCount=shots.length
  const effects:Effect[]=[]
  const reserved=w.queue.filter(e=>e.owner===me.id).flatMap(e=>e.packets).reduce((n,s)=>n+slots(s),0)
  let used=shots.reduce((n,s)=>s.owner===me.id?n+slots(s):n,reserved)
  for(const op of active){
    const {line,handle}=op,issue=checkOp(op)
    if(issue)return fail(line,issue)
    const s=shots.find(b=>b.owner===me.id&&b.handle===handle)
    if(op.op==='create'){
      if(used>=MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
      if(energy<op.energy)return fail(line,'Нужно '+op.energy+' энергии, доступно '+Math.floor(energy))
      energy-=op.energy
      used++
      if(s)delete s.handle
      const shot=spawn({aim:input.aim,power:op.energy,speed:op.speed/HZ,radius:9,
        turn:0,bounces:0,blast:false,split:false},me.p,me.id,w.tick)
      shot.life=4*HZ
      shot.handle=handle
      shots.push(shot)
      effects.push({kind:'shot',id:me.id,p:me.p,aim:shot.aim})
      notice='Запуск · −'+op.energy+' энергии'
    }else if(s){
      if(op.op==='turn'){
        const cursor=input.cursor!
        if(distance(s.p,cursor)<.001)continue
        const delta=angle(s.p,cursor)-s.aim,limit=op.rate*rad/HZ
        const turn=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-limit,limit)
        const degrees=(s.turned??0)+Math.abs(turn)/rad
        const cost=Math.floor((degrees+1e-8)/30)
        if(s.power<=cost)return fail(line,'На поворот не осталось энергии снаряда')
        s.power-=cost
        s.turned=degrees-cost*30
        s.aim+=turn
      }else{
        const {count,spread}=op
        if(used-1+count>MAX_SHOTS)return fail(line,'Лимит '+MAX_SHOTS+' снарядов')
        if(s.power<count)return fail(line,'Для '+count+' осколков нужно '+count+' энергии, осталось '+s.power)
        const index=shots.indexOf(s)
        if(index<oldCount)oldCount--
        shots.splice(index,1)
        used+=count-1
        for(let i=0;i<count;i++){
          const offset=spread===360?i*360/count:spread*(i/(count-1)-.5)
          const child:Shot={...s,aim:s.aim+offset*rad,power:divide(s.power,count,i),
            life:Math.min(s.life,HZ),radius:5,speed:9}
          delete child.handle
          delete child.turned
          shots.push(child)
        }
        effects.push({kind:'split',id:me.id,p:s.p})
        notice='Осколков — '+count+' · суммарный урон '+s.power
      }
    }
  }
  lab.spent+=me.energy-energy
  lab.notice=notice
  me.energy=energy
  w.shots=shots
  w.effects.push(...effects)
  return oldCount
}
