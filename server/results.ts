import type {DatabaseSync} from 'node:sqlite'
import type {Report} from '../src/challenge.ts'
import type {Group} from './db.ts'
import type {Task} from './catalog.ts'
import {missing,taskIds} from './validation.ts'

type Stats={students:number,solved:number,lastActive:number|null}
type Score=Pick<Report,'stars'|'energy'|'ops'|'passed'|'total'|'error'>
type Cell=Score & {ok:boolean,tries:number,last:number}
type Student={id:number,nick:string,created:number,lastSeen:number,cells:Record<string,Cell>}

export function groups(db:DatabaseSync,org:number,id?:number){
  const rows=db.prepare(`
    WITH roster AS (
      SELECT s.id,s.grp,s.lastSeen,count(DISTINCT a.task) AS solved
      FROM groups g JOIN students s ON s.grp=g.id
      LEFT JOIN attempts a ON a.student=s.id AND a.ok=1 AND a.task IN (SELECT value FROM json_each(g.tasks))
      WHERE g.org=? AND (? IS NULL OR g.id=?) GROUP BY s.id
    )
    SELECT g.id,g.name,g.code,g.open,g.archived,g.created,g.tasks,
      count(r.id) AS students,coalesce(sum(r.solved),0) AS solved,max(r.lastSeen) AS lastActive
    FROM groups g LEFT JOIN roster r ON r.grp=g.id
    WHERE g.org=? AND (? IS NULL OR g.id=?) GROUP BY g.id ORDER BY g.id DESC
  `).all(org,id??null,id??null,org,id??null,id??null) as (Group & Stats)[]
  return rows.map(g=>({...g,open:!!g.open,archived:!!g.archived,tasks:taskIds(g)}))
}

export function info(db:DatabaseSync,org:number,id:number){
  return groups(db,org,id)[0]??missing()
}

export function describe(ids:string[],tasks:Map<string,Task>){
  return ids.flatMap(id=>{
    const t=tasks.get(id)
    return t?[{id,title:t.title,topic:t.topic,level:t.level}]:[]
  })
}

// A solved task shows its best attempt, an unsolved one shows the latest failure.
// The latest source can differ from the best submission.
function results(db:DatabaseSync,group:number,student?:number,task?:string){
  const rows=db.prepare(`
    WITH ranked AS (
      SELECT a.id, row_number() OVER (
        PARTITION BY a.student,a.task ORDER BY a.ok DESC,a.stars DESC,
        CASE WHEN a.ok THEN a.energy END,CASE WHEN a.ok THEN a.ops END,a.id DESC
      ) AS place, count(*) OVER pair AS tries, max(a.id) OVER pair AS latest
      FROM students s JOIN groups g ON g.id=s.grp JOIN attempts a ON a.student=s.id
      WHERE s.grp=? AND (? IS NULL OR s.id=?) AND (? IS NULL OR a.task=?)
        AND a.task IN (SELECT value FROM json_each(g.tasks))
      WINDOW pair AS (PARTITION BY a.student,a.task)
    )
    SELECT a.student,a.task,a.ok,a.stars,a.energy,a.ops,a.passed,a.total,a.error,r.tries,
      l.created AS last,CASE WHEN ? THEN l.source ELSE '' END AS source
    FROM ranked r JOIN attempts a ON a.id=r.id JOIN attempts l ON l.id=r.latest WHERE r.place=1
  `).all(group,student??null,student??null,task??null,task??null,Number(!!student&&!task))
  return rows as (Score & {student:number,task:string,ok:number,tries:number,last:number,source:string})[]
}

export function progress(db:DatabaseSync,group:number,student:number,filter?:string){
  const cells:Record<string,Cell>={},sources:Record<string,string>={}
  for(const {task,source,student:_,...cell} of results(db,group,student,filter)){
    cells[task]={...cell,ok:!!cell.ok}
    sources[task]=source
  }
  return {cells,sources}
}

export function roster(db:DatabaseSync,group:number){
  const rows=db.prepare('SELECT id,nick,created,lastSeen FROM students WHERE grp=? ORDER BY id')
    .all(group) as Omit<Student,'cells'>[]
  const students=new Map<number,Student>()
  for(const row of rows)students.set(row.id,{...row,cells:{}})
  for(const {student,task,source:_,...cell} of results(db,group)){
    students.get(student)!.cells[task]={...cell,ok:!!cell.ok}
  }
  return [...students.values()].map(student=>{
    let stars=0,solved=0,energy=0
    for(const cell of Object.values(student.cells)){
      stars+=cell.stars
      solved+=Number(cell.ok)
      // Failed tries must not cost a place in the ranking.
      if(cell.ok)energy+=cell.energy
    }
    return {student,stars,solved,energy}
  }).sort((a,b)=>b.stars-a.stars||b.solved-a.solved||a.energy-b.energy)
}

export function record(db:DatabaseSync,student:number,task:string,source:string,r:Report,now:number){
  db.prepare(`INSERT INTO attempts(student,task,source,ok,stars,energy,ops,passed,total,error,engine,created)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(student,task,source,Number(r.ok),r.stars,r.energy,r.ops,r.passed,r.total,r.error,r.engine,now)
}

export function history(db:DatabaseSync,student:number,task:string){
  const rows=db.prepare(`SELECT id,task,source,ok,stars,energy,ops,passed,total,error,created
    FROM attempts WHERE student=? AND task=? ORDER BY id DESC LIMIT 50`).all(student,task)
  return rows.map(row=>({...row,ok:!!row.ok}))
}

function quote(s:string){
  return '"'+(/^[=+\-@\t]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
}

export function csv(rows:ReturnType<typeof roster>,ids:string[],tasks:Map<string,Task>){
  const header=['Ученик','Звёзды','Решено','Энергия',...describe(ids,tasks).map(t=>t.title)]
  const lines=[header.map(quote).join(';')]
  for(const {student,stars,solved,energy} of rows){
    const scores=ids.map(id=>student.cells[id]?.stars??'')
    lines.push([quote(student.nick),stars,solved,energy,...scores].join(';'))
  }
  return '\uFEFF'+lines.join('\r\n')+'\r\n'
}
