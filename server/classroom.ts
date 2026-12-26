import type {DatabaseSync} from 'node:sqlite'
import {transaction,type Group,type Org} from './db.ts'
import {info} from './results.ts'
import {catalog,course} from './catalog.ts'
import {active,assignment,code,Failure,field,flag,invalid,missing,name,quota,taskIds,unauthorized,type Body} from './validation.ts'

function uniqueCode(db:DatabaseSync){
  let next=code()
  while(db.prepare('SELECT 1 FROM groups WHERE code=?').get(next))next=code()
  return next
}

export function changeGroup(db:DatabaseSync,orgId:number,now:()=>number,body:Body,id?:number){
  return transaction(db,()=>{
    const group=id===undefined?undefined:info(db,orgId,id),known=catalog(db,orgId)
    const archived=group?flag(body.archived,Number(group.archived)):0
    if(!group||(group.archived&&!archived)){
      const org=db.prepare('SELECT * FROM orgs WHERE id=?').get(orgId) as Org
      const count=db.prepare('SELECT count(*) AS n FROM groups WHERE org=? AND archived=0').get(orgId)!
      quota(org,now(),'groups',Number(count.n))
    }
    if(!group){
      const created=db.prepare('INSERT INTO groups(org,name,code,created,tasks) VALUES (?,?,?,?,?)')
        .run(orgId,name(body.name),uniqueCode(db),now(),assignment(body.tasks,known,course.keys()))
      return info(db,orgId,created.lastInsertRowid)
    }
    if(body.newCode!==undefined&&body.newCode!==true)invalid()
    db.prepare('UPDATE groups SET name=?,open=?,archived=?,code=?,tasks=? WHERE id=? AND org=?')
      .run(body.name===undefined?group.name:name(body.name),flag(body.open,Number(group.open)),archived,
        body.newCode?uniqueCode(db):group.code,assignment(body.tasks===undefined?group.tasks:body.tasks,known),group.id,orgId)
    return info(db,orgId,group.id)
  })
}

type Student={id:number,nick:string,key:string}
function details(student:Student,group:{name:string}){
  const {id,nick,key}=student
  return {student:{id,nick,key},group:{name:group.name}}
}

export function join(db:DatabaseSync,body:Body,now:number){
  const nick=name(body.nick),normalized=nick.toLowerCase(),entry=field(body.code,6).toUpperCase()
  const key=field(body.key,120,true).toUpperCase()
  return transaction(db,()=>{
    const group=db.prepare('SELECT * FROM groups WHERE code=?').get(entry) as Group & {org:number}
    if(!group)missing('Группа не найдена')
    if(group.archived)throw new Failure(403,'closed','Вход в группу закрыт')
    const existing=db.prepare('SELECT id,nick,key FROM students WHERE grp=? AND normalized=?')
      .get(group.id,normalized) as Student|undefined
    if(existing){
      if(existing.key!==key)throw new Failure(409,'nick_taken','Имя занято. Проверьте личный ключ')
      db.prepare('UPDATE students SET lastSeen=? WHERE id=?').run(now,existing.id)
      return details(existing,group)
    }
    if(key)missing('Проверьте имя и личный ключ')
    // Closing entry stops newcomers, students of the group can still return.
    if(!group.open)throw new Failure(403,'closed','Вход в группу закрыт')
    const org=db.prepare('SELECT * FROM orgs WHERE id=?').get(group.org) as Org
    const count=db.prepare('SELECT count(*) AS n FROM students WHERE grp=?').get(group.id)!
    quota(org,now,'students',Number(count.n))
    const personal=code()
    const id=db.prepare('INSERT INTO students(grp,nick,normalized,key,created,lastSeen) VALUES (?,?,?,?,?,?)')
      .run(group.id,nick,normalized,personal,now,now).lastInsertRowid
    return details({id,nick,key:personal},group)
  })
}

export function pupil(db:DatabaseSync,id:number,now:number){
  const row=db.prepare(`SELECT s.id,s.nick,s.key,g.name,g.id AS grp,g.org,g.tasks,g.archived,o.until
    FROM students s JOIN groups g ON g.id=s.grp JOIN orgs o ON o.id=g.org WHERE s.id=?`).get(id) as
    Student & Pick<Group,'name'|'tasks'|'archived'> & {grp:number,org:number,until:number}
  if(!row)unauthorized()
  db.prepare('UPDATE students SET lastSeen=? WHERE id=? AND lastSeen<>?').run(now,id,now)
  return {...details(row,row),grp:row.grp,org:row.org,ids:taskIds(row),archived:row.archived,until:row.until}
}

export function canSubmit(student:ReturnType<typeof pupil>,task:string,now:number){
  if(!student.ids.includes(task))missing('Задача не выдана')
  active(student,now)
  if(student.archived)throw new Failure(403,'closed','Группа в архиве')
}

export function studentKey(db:DatabaseSync,id:number,previous:string){
  const key=code(previous)
  db.prepare('UPDATE students SET key=? WHERE id=?').run(key,id)
  db.prepare('DELETE FROM sessions WHERE student=?').run(id)
  return {key}
}
