import {R,X,Y,distance,valid,type Point} from './map.ts'
import {compile,LabError} from './lab-compiler.ts'
import {grade,type Challenge,type Goal,type Key,type Scene} from './challenge.ts'
import type {Input} from './abilities.ts'

// Tasks built by teachers. The server treats them as untrusted data and rebuilds
// every object field by field, so nothing unknown gets stored or simulated.
export const bounds={scenes:4,keys:160,goals:6,duration:[500,8000]} as const
export class TaskError extends Error{}
type Raw=Record<string,unknown>
function fail(text:string):never{throw new TaskError(text)}
function object(v:unknown,name:string):Raw{
  return v&&typeof v==='object'&&!Array.isArray(v)?v as Raw:fail(name+': неверный формат')
}
function text(v:unknown,name:string,max:number,min=1){
  if(typeof v!=='string')return fail(name+': нужен текст')
  const s=v.trim()
  if(s.length<min)return fail(name+': заполните поле')
  if(s.length>max)return fail(name+': не больше '+max+' знаков')
  if(/[\p{Cc}\p{Cf}]/u.test(s.replace(/[\n\t]/g,'')))return fail(name+': уберите служебные символы')
  return s
}
function number(v:unknown,name:string,min:number,max:number){
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)return fail(name+': число от '+min+' до '+max)
  return Math.round(v*100)/100
}
function point(v:unknown,name:string,free=true):Point{
  const p=object(v,name),q={x:number(p.x,name,-X,X),y:number(p.y,name,-Y,Y)}
  return free&&!valid(q)?fail(name+': место занято стеной'):q
}
function list(v:unknown,name:string,min:number,max:number){
  if(!Array.isArray(v)||v.length<min||v.length>max)return fail(name+': от '+min+' до '+max)
  return v as unknown[]
}
const ids=[1,2,3] as const
type Target=typeof ids[number]

function goal(v:unknown,targets:Scene['targets']):Goal{
  const g=object(v,'Цель')
  const target=()=>{
    const id=ids.find(i=>i===g.target)
    return id&&targets[id]?id:fail('Цель: выберите мишень, которая есть на сцене')
  }
  switch(g.kind){
    case 'damage':return {kind:g.kind,target:target(),min:number(g.min,'Урон',1,1000)}
    case 'down':case 'spare':return {kind:g.kind,target:target()}
    case 'total':case 'blocked':return {kind:g.kind,min:number(g.min,'Урон',1,1000)}
    case 'hp':return {kind:g.kind,min:number(g.min,'Здоровье',1,100)}
    case 'energy':return {kind:g.kind,max:number(g.max,'Энергия',1,1000)}
    case 'reach':return {kind:g.kind,p:point(g.p,'Круг'),radius:number(g.radius,'Радиус круга',R,300)}
    default:return fail('Неизвестная цель')
  }
}
function scene(v:unknown,index:number):Scene{
  const s=object(v,'Сцена '+(index+1)),hero=point(s.hero,'Герой')
  const raw=object(s.targets,'Мишени'),targets:Scene['targets']={}
  for(const id of ids)if(raw[id]!==undefined){
    targets[id]=point(raw[id],'Мишень')
    if(distance(hero,targets[id]!)<2*R)return fail('Мишень стоит вплотную к герою')
  }
  const duration=number(s.duration,'Длительность',...bounds.duration)
  let last=0
  const keys=list(s.keys,'Запись игры',1,bounds.keys).map(item=>{
    const k=object(item,'Запись'),key:Key={t:number(k.t,'Время',last,duration)}
    last=key.t
    for(const name of ['fire','dash'] as const)if(k[name]!==undefined)key[name]=!!k[name]
    for(const name of ['x','y'] as const)if(k[name]!==undefined)key[name]=number(k[name],'Движение',-1,1)
    if(k.cursor!==undefined)key.cursor=point(k.cursor,'Прицел',false)
    return key
  })
  return {name:text(s.name,'Название сцены',28),hero,targets,armed:!!s.armed,still:!!s.still,keys,duration,
    goals:list(s.goals,'Цели сцены',1,bounds.goals).map(g=>goal(g,targets))}
}
export function parseChallenge(v:unknown,id:string):Challenge{
  const c=object(v,'Задача'),par=object(c.par,'Нормы')
  const level=ids.find((i:Target)=>i===c.level)??fail('Выберите сложность')
  const starter=text(c.starter,'Заготовка',8192)
  try{compile(starter)}
  catch(e){return e instanceof LabError?fail('Заготовка, строка '+e.line+': '+e.message):Promise.reject(e) as never}
  return {id,title:text(c.title,'Название',60),topic:text(c.topic,'Тема',80),level,story:text(c.story,'Условие',600),
    hint:text(c.hint,'Подсказка',300),starter,scenes:list(c.scenes,'Сцены',1,bounds.scenes).map(scene),
    par:{energy:number(par.energy,'Норма энергии',0,1000),ops:number(par.ops,'Норма команд',1,16)}}
}
// A task is accepted only when its own solution works and the starter does not.
export function checkSolvable(c:Challenge,solution:string){
  const report=grade(solution,c)
  if(!report.ok){
    const bad=report.scenes.find(s=>!s.ok)
    fail('Эталон не решает задачу. '+(bad?'Сцена «'+bad.name+'»: '+(bad.error||bad.goals.filter(g=>!g.ok).map(g=>g.text.toLowerCase()).join(', ')):report.error))
  }
  if(grade(c.starter,c).ok)fail('Заготовка уже решает задачу. Оставьте ученику работу.')
  return report
}

// Turns live play into a short list of keyframes for a scripted scene.
export class Recorder{
  keys:Key[]=[]
  held={fire:false,dash:false,x:0,y:0}
  sampled=-Infinity
  add(t:number,input:Input){
    // Rounding up would replay the key one step late and swallow a quick tap.
    const key:Key={t:Math.floor(t)}
    for(const name of ['fire','dash'] as const)if(!!input[name]!==this.held[name])key[name]=this.held[name]=!!input[name]
    for(const name of ['x','y'] as const)if(input[name]!==this.held[name])key[name]=this.held[name]=input[name]
    const changed=Object.keys(key).length>1
    if(input.cursor&&(changed||t-this.sampled>=90)){
      key.cursor={x:Math.round(input.cursor.x),y:Math.round(input.cursor.y)}
      this.sampled=t
    }
    if(changed||key.cursor)this.keys.push(key)
  }
  // Drop cursor samples that lie on the straight glide between their neighbours.
  result(){
    const out:Key[]=[]
    this.keys.forEach((k,i)=>{
      const a=out.filter(q=>q.cursor).at(-1),b=this.keys.slice(i+1).find(q=>q.cursor)
      if(k.cursor&&a&&b&&Object.keys(k).length===2){
        const f=(k.t-a.t)/(b.t-a.t||1)
        const line={x:a.cursor!.x+(b.cursor!.x-a.cursor!.x)*f,y:a.cursor!.y+(b.cursor!.y-a.cursor!.y)*f}
        if(distance(line,k.cursor)<4)return
      }
      out.push(k)
    })
    return out
  }
}
