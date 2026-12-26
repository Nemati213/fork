import {randomInt} from 'node:crypto'
import {challenges} from '../src/challenges.ts'
import {limits,type Org} from './db.ts'

export class Failure extends Error{
  status:number
  code:string
  constructor(status:number,code:string,message:string){
    super(message)
    this.status=status
    this.code=code
  }
}

export function invalid(message='Проверьте поля запроса'):never{
  throw new Failure(400,'invalid',message)
}
export function missing(message='Не найдено'):never{
  throw new Failure(404,'not_found',message)
}
export function unauthorized():never{
  throw new Failure(401,'unauthorized','Войдите снова')
}
export function active(org:Pick<Org,'until'>,now:number){
  if(org.until<=now)throw new Failure(403,'plan_expired','Срок тарифа истёк')
}
export function quota(org:Org,now:number,kind:keyof typeof limits.trial,count:number){
  active(org,now)
  if(count>=limits[org.plan][kind])throw new Failure(403,'plan_limit','Достигнут лимит тарифа')
}

export type Body=Record<string,unknown>
export function name(value:unknown){
  if(typeof value!=='string'||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value))invalid('Недопустимые символы в имени')
  const result=value.normalize().trim().replace(/\s+/gu,' ')
  if(!result||result.length>120)invalid('Укажите имя длиной до 120 символов')
  return result
}
export function field(value:unknown,max:number,optional=false){
  if(optional&&value===undefined)return ''
  if(typeof value!=='string'||value.length>max||(!optional&&!value.trim())||value.includes('\0'))invalid()
  return value.trim()
}
export function flag(value:unknown,fallback:number){
  if(value===undefined)return fallback
  if(typeof value!=='boolean')invalid()
  return Number(value)
}
export function code(previous=''){
  const alphabet='ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let result=''
  do{
    result=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')
  }while(result===previous)
  return result
}
export const tasks=new Map(challenges.map(({id,title,topic,level})=>[id,{id,title,topic,level}]))
export function assignment(value:unknown){
  if(value===undefined)return JSON.stringify([...tasks.keys()])
  if(!Array.isArray(value)||new Set(value).size!==value.length||value.some(id=>!tasks.has(id)))
    invalid('Проверьте список задач')
  return JSON.stringify(value)
}
export function taskIds(group:{tasks:string}):string[]{
  return JSON.parse(group.tasks)
}

export function rateLimiter(now:()=>number){
  const events=new Map<string,number[]>()
  let cleanup=0
  return (key:string,max:number)=>{
    const t=now(),since=t-60000
    if(t>=cleanup){
      for(const [id,times] of events)if(times.at(-1)!<=since)events.delete(id)
      cleanup=t+60000
    }
    const times=(events.get(key)??[]).filter(time=>time>since)
    if(times.length>=max)throw new Failure(429,'rate_limit','Слишком много запросов. Попробуйте через минуту')
    times.push(t)
    events.set(key,times)
  }
}
