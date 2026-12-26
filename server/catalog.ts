import type {DatabaseSync} from 'node:sqlite'
import type {Challenge} from '../src/challenge.ts'
import {challenges} from '../src/challenges.ts'
import {parseChallenge,TaskError} from '../src/custom.ts'
import {transaction,type Org} from './db.ts'
import {field,invalid,missing,quota,taskIds,type Body} from './validation.ts'

export type Task=Pick<Challenge,'id'|'title'|'topic'|'level'>
export const course=new Map(challenges.map(c=>[c.id,c]))
type Row={id:number,data:string,solution:string}

function load({id,data}:Pick<Row,'id'|'data'>):Challenge{
  return {...JSON.parse(data),id:'own-'+id}
}
export function own(db:DatabaseSync,org:number){
  const rows=db.prepare('SELECT id,data,solution FROM tasks WHERE org=? ORDER BY id').all(org) as Row[]
  return rows.map(row=>({...load(row),solution:row.solution}))
}
// Built-in tasks plus the tasks of one school. Other schools never see them.
export function catalog(db:DatabaseSync,org:number){
  const rows=db.prepare('SELECT id,data FROM tasks WHERE org=? ORDER BY id').all(org) as Row[]
  return new Map([...course,...rows.map(row=>['own-'+row.id,load(row)] as const)])
}

export function draft(body:Body){
  try{return {task:parseChallenge(body.task,'own'),solution:field(body.solution,8192)}}
  catch(e){
    if(e instanceof TaskError)invalid(e.message)
    throw e
  }
}
export function save(db:DatabaseSync,orgId:number,now:number,{task,solution}:ReturnType<typeof draft>,id?:number){
  const data=JSON.stringify({...task,id:undefined})
  return transaction(db,()=>{
    if(id!==undefined){
      if(!db.prepare('UPDATE tasks SET data=?,solution=? WHERE id=? AND org=?').run(data,solution,id,orgId).changes)missing()
      return {...load({id,data}),solution}
    }
    const org=db.prepare('SELECT * FROM orgs WHERE id=?').get(orgId) as Org
    const count=db.prepare('SELECT count(*) AS n FROM tasks WHERE org=?').get(orgId)!
    quota(org,now,'tasks',Number(count.n))
    const added=db.prepare('INSERT INTO tasks(org,data,solution,created) VALUES (?,?,?,?)').run(orgId,data,solution,now)
    return {...load({id:Number(added.lastInsertRowid),data}),solution}
  })
}
export function removeTask(db:DatabaseSync,org:number,id:number){
  transaction(db,()=>{
    if(!db.prepare('DELETE FROM tasks WHERE id=? AND org=?').run(id,org).changes)missing()
    for(const g of db.prepare('SELECT id,tasks FROM groups WHERE org=?').all(org) as {id:number,tasks:string}[]){
      const ids=taskIds(g)
      if(ids.includes('own-'+id))db.prepare('UPDATE groups SET tasks=? WHERE id=?').run(JSON.stringify(ids.filter(t=>t!=='own-'+id)),g.id)
    }
  })
}
