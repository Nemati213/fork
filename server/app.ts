import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {DatabaseSync} from 'node:sqlite'
import {database,transaction} from './db.ts'
import {login,sessions} from './auth.ts'
import {canSubmit,changeGroup,join,pupil,studentKey} from './classroom.ts'
import {csv,describe,groups,history,info,progress,record,roster} from './results.ts'
import {catalog,course,draft,own,removeTask,save} from './catalog.ts'
import {grader} from './grader.ts'
import {error,headers,json,readBody,serve} from './http.ts'
import {active,Failure,field,invalid,missing,name,rateLimiter,unauthorized,type Body} from './validation.ts'

type Options={db:string|DatabaseSync,dist:string,origin:string,proxy:boolean,now?:()=>number}

async function solution(id:string){
  if(!course.has(id))missing('Задача не найдена')
  const url=new URL('./solutions.ts',import.meta.url)
  try{
    const {solutions}=await import(url.href)
    if(!solutions[id])missing('Эталон для этой задачи ещё не опубликован')
    const {source,note}=solutions[id]
    return {source,note}
  }catch(e){
    const err=e as {code:string,url:string}
    if(err.code==='ERR_MODULE_NOT_FOUND'&&err.url===url.href)missing('Эталонные решения ещё не установлены')
    throw e
  }
}

export function createApp({db:file,dist,origin,proxy,now=Date.now}:Options){
  const site=new URL(origin)
  if(!['http:','https:'].includes(site.protocol))throw new Error('Проверьте FORK_ORIGIN')
  // Both names mean this computer, people type either of them.
  const origins=[site.origin,...(site.hostname==='127.0.0.1'?[site.origin.replace('127.0.0.1','localhost')]:[])]
  const db=database(file),checks=grader(),limit=rateLimiter(now)
  const server=createServer((req,res)=>{
    headers(res)
    handle(req,res).catch(e=>{
      req.resume()
      error(res,e)
    })
  })
  server.on('close',()=>{
    checks.close()
    if(typeof file==='string')db.close()
  })

  async function handle(req:IncomingMessage,res:ServerResponse){
    const [path,query]=(req.url??'').split('?',2),method=req.method
    if(method==='GET'&&path==='/healthz')return json(res,{ok:true})
    if(!path.startsWith('/api/')){
      if(method==='GET'||method==='HEAD')return serve(dist,path,res)
      missing()
    }
    const route=method+' '+path.slice(5)
    const body:Body=method==='GET'?{}:await readBody(req,origins,path.startsWith('/api/tasks')?128*1024:undefined)
    const session=sessions(db,req,res,site.protocol==='https:',now)
    const forwarded=proxy&&req.headers['x-forwarded-for']
    const ip=(typeof forwarded==='string'&&forwarded.split(',').at(-1)?.trim())||req.socket.remoteAddress
    if(route==='POST signup'||route==='POST login'){
      const signup=route==='POST signup'
      limit(route+ip,signup?10:20)
      const id=signup?await session.signup(body):await login(db,body)
      const me=session.me(id)
      session.set('teacher',id)
      return json(res,me)
    }
    if(route==='POST logout'||route==='POST leave'){
      session.set(route==='POST logout'?'teacher':'student')
      return json(res,{ok:true})
    }
    if(route==='POST join'){
      // A whole school often shares one address, so count each group separately.
      limit(route+ip,300)
      limit(route+ip+' '+String(body.code).slice(0,8).toUpperCase(),60)
      const result=join(db,body,now())
      session.set('student',result.student.id)
      return json(res,result)
    }
    if(route==='GET play'||route==='GET board'||route==='POST submit'){
      const id=session.current('student')
      const student=pupil(db,id,now()),{grp,ids,org}=student,known=catalog(db,org)
      if(route==='GET play')return json(res,{
        student:student.student,group:student.group,tasks:describe(ids,known),...progress(db,grp,id),
        custom:ids.flatMap(t=>!course.has(t)&&known.get(t)||[])
      })
      if(route==='GET board'){
        const rows=roster(db,grp).map(({student,stars,solved,energy})=>({nick:student.nick,stars,solved,energy,me:student.id===id}))
        return json(res,{rows})
      }
      limit('submit'+id,20)
      const {task,source}=body
      if(typeof task!=='string'||typeof source!=='string')invalid()
      if(source.length>8192)throw new Failure(413,'source_length','Программа длиннее 8192 символов')
      canSubmit(student,task,now())
      const report=await checks.grade(source,course.has(task)?task:known.get(task)??missing())
      // The teacher may have removed the task or revoked the session while grading.
      const cell=transaction(db,()=>{
        if(session.current('student')!==id)unauthorized()
        const t=now()
        canSubmit(pupil(db,id,t),task,t)
        record(db,id,task,source,report,t)
        return progress(db,grp,id,task).cells[task]
      })
      return json(res,{report,cell})
    }

    const me=session.me(),org=me.org
    if(route==='GET me')return json(res,me)
    if(route==='GET groups')return json(res,{groups:groups(db,org.id)})
    if(route==='POST groups')return json(res,changeGroup(db,org.id,now,body))
    if(route==='POST password'){
      limit(route+me.user.id,10)
      await session.password(body)
      return json(res,{ok:true})
    }
    if(route==='GET tasks')return json(res,{tasks:own(db,org.id)})
    const task=/^\/api\/tasks(?:\/own-(\d{1,15}))?$/.exec(path)
    if(task){
      const id=task[1]===undefined?undefined:Number(task[1])
      if(id!==undefined&&!db.prepare('SELECT 1 FROM tasks WHERE id=? AND org=?').get(id,org.id))missing()
      if(method==='DELETE'&&id!==undefined){
        removeTask(db,org.id,id)
        return json(res,{ok:true})
      }
      if(method!==(id===undefined?'POST':'PATCH'))missing()
      active(org,now())
      limit('tasks'+org.id,30)
      const next=draft(body),report=await checks.grade(next.solution,next.task,true)
      return json(res,{task:save(db,org.id,now(),next,id),report})
    }
    if(route==='POST teachers')return json(res,await session.invite(body))
    if(route==='GET teachers'){
      const teachers=db.prepare('SELECT id,name,email,role FROM teachers WHERE org=? ORDER BY id').all(org.id)
      return json(res,{teachers})
    }
    if(route==='POST billing'){
      const {plan}=body
      if(plan!=='solo'&&plan!=='school')invalid('Выберите тариф')
      const result=db.prepare('INSERT INTO invoices(org,plan,company,inn,contact,comment,created) VALUES (?,?,?,?,?,?,?)')
        .run(org.id,plan,name(body.company),field(body.inn,32,true),field(body.contact,300),field(body.comment,2000,true),now())
      return json(res,{id:result.lastInsertRowid,status:'new'})
    }
    const example=/^GET solutions\/([\w-]+)$/.exec(route)
    if(example){
      const mine=own(db,org.id).find(t=>t.id===example[1])
      return json(res,mine?{source:mine.solution,note:mine.hint}:await solution(example[1]))
    }

    const group=/^\/api\/groups\/(\d+)(\/report\.csv)?$/.exec(path)
    if(group){
      const id=Number(group[1])
      if(!Number.isSafeInteger(id))missing()
      if(method==='GET'){
        const item=info(db,org.id,id),rows=roster(db,id)
        if(group[2]){
          res.setHeader('Content-Type','text/csv; charset=utf-8')
          res.setHeader('Content-Disposition','attachment; filename="group-'+id+'.csv"')
          return res.end(csv(rows,item.tasks,catalog(db,org.id)))
        }
        return json(res,{group:item,tasks:describe(item.tasks,catalog(db,org.id)),students:rows.map(r=>r.student)})
      }
      if(group[2])missing()
      if(method==='PATCH')return json(res,changeGroup(db,org.id,now,body,id))
      if(method==='DELETE'){
        if(!db.prepare('DELETE FROM groups WHERE id=? AND org=?').run(id,org.id).changes)missing()
        return json(res,{ok:true})
      }
    }
    const student=/^\/api\/students\/(\d+)(\/tries|\/key)?$/.exec(path)
    if(student){
      const id=Number(student[1])
      if(!Number.isSafeInteger(id))missing()
      const row=db.prepare('SELECT s.key FROM students s JOIN groups g ON g.id=s.grp WHERE s.id=? AND g.org=?')
        .get(id,org.id)
      if(!row)missing()
      if(method==='GET'&&student[2]==='/tries'){
        const task=field(new URLSearchParams(query).get('task'),120)
        return json(res,{tries:history(db,id,task)})
      }
      if(method==='POST'&&student[2]==='/key')
        return json(res,transaction(db,()=>studentKey(db,id,String(row.key))))
      if(method==='DELETE'&&!student[2]){
        db.prepare('DELETE FROM students WHERE id=?').run(id)
        return json(res,{ok:true})
      }
    }
    const teacher=/^DELETE teachers\/(\d+)$/.exec(route)
    if(teacher){
      const id=Number(teacher[1])
      if(!Number.isSafeInteger(id)||!db.prepare('SELECT 1 FROM teachers WHERE id=? AND org=?').get(id,org.id))missing()
      session.owner()
      if(id===me.user.id)invalid('Нельзя удалить себя')
      db.prepare('DELETE FROM teachers WHERE id=? AND org=?').run(id,org.id)
      return json(res,{ok:true})
    }
    missing()
  }
  return server
}
