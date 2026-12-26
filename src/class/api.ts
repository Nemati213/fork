import type {Challenge,Report} from '../challenge.ts'

export type Limits={teachers:number,groups:number,students:number,tasks:number}
export type Me={user:{id:number,name:string,email:string,role:'owner'|'teacher'},
  org:{id:number,name:string,plan:'trial'|'solo'|'school',until:number,active:boolean,limits:Limits}}
export type GroupInfo={id:number,name:string,code:string,open:boolean,archived:boolean,created:number,
  students:number,tasks:string[],solved:number,lastActive:number|null}
export type Cell={tries:number,ok:boolean,stars:number,energy:number,ops:number,passed:number,total:number,
  last:number,error:string}
export type Task={id:string,title:string,topic:string,level:1|2|3}
export type StudentRow={id:number,nick:string,created:number,lastSeen:number,cells:Record<string,Cell>}
export type GroupView={group:GroupInfo,tasks:Task[],students:StudentRow[]}
export type Try={id:number,task:string,source:string,ok:boolean,stars:number,energy:number,ops:number,
  passed:number,total:number,error:string,created:number}
export type Join={student:{id:number,nick:string,key:string},group:{name:string}}
export type Play=Join & {tasks:Task[],cells:Record<string,Cell>,sources:Record<string,string>,custom:Challenge[]}
export type Submitted={report:Report,cell:Cell}
export type Rank={nick:string,stars:number,solved:number,energy:number,me:boolean}

export class ApiError extends Error{
  code:string
  constructor(code:string,message:string){super(message);this.code=code}
}
export async function api<T>(method:'GET'|'POST'|'PATCH'|'DELETE',path:string,body?:unknown):Promise<T>{
  let response:Response
  try{
    response=await fetch('/api/'+path,{method,headers:method==='GET'?{}:{'Content-Type':'application/json'},
      body:method==='GET'?undefined:JSON.stringify(body??{})})
  }catch{throw new ApiError('offline','Нет связи с сервером. Проверьте интернет и повторите.')}
  const data=await response.json().catch(()=>null)
  if(!response.ok)throw new ApiError(data?.error?.code??'http_'+response.status,data?.error?.message??'Сервер не ответил. Повторите позже.')
  return data as T
}
