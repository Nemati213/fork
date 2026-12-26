import type {DatabaseSync} from 'node:sqlite'
import {grade} from '../src/challenge.ts'
import {account,addTeacher} from './auth.ts'
import {course} from './catalog.ts'
import {day,transaction} from './db.ts'
import {record} from './results.ts'
import {code} from './validation.ts'

// A fictional school for product demos. Every result comes from the real grader.
const students:[string,number,number][]=[['Алина',16,0],['Марк',9,3],['Тимур',12,1],['Соня',6,4],['Лев',14,0],['Ева',7,0],
  ['Игорь',4,5],['Полина',10,1],['Савва',3,0],['Диана',11,3],['Роман',5,1],['Ника',0,0]]
export async function demo(db:DatabaseSync,email:string,password:string,now:number){
  const {solutions}=await import('./solutions.ts')
  const user=await account({email,name:'Демо',password})
  const tasks=[...course.values()].filter(c=>solutions[c.id])
  return transaction(db,()=>{
    const org=db.prepare('INSERT INTO orgs(name,plan,until) VALUES (?,?,?)').run('Пример','school',now+30*day).lastInsertRowid
    addTeacher(db,org,'owner',user)
    const entry=code()
    const group=db.prepare('INSERT INTO groups(org,name,code,created,tasks) VALUES (?,?,?,?,?)')
      .run(org,'Пример: 7 класс',entry,now-50*60000,JSON.stringify(tasks.map(t=>t.id))).lastInsertRowid
    students.forEach(([nick,solved,failed],n)=>{
      const start=now-(40-n)*60000
      const id=Number(db.prepare('INSERT INTO students(grp,nick,normalized,key,created,lastSeen) VALUES (?,?,?,?,?,?)')
        .run(group,nick,nick.toLowerCase(),code(),start,solved?now-n*20000:start).lastInsertRowid)
      const tries=tasks.slice(0,solved).flatMap((c,i)=>{
        const good=solutions[c.id].source
        // Some learners solve at once, others hand in the starter first.
        return (i+n)%3?[[c,good] as const]:[[c,c.starter] as const,[c,good] as const]
      })
      const next=tasks[solved]
      if(next)for(let i=0;i<failed;i++)tries.push([next,i%3===1?next.starter.replace('create','creat'):next.starter])
      tries.forEach(([c,source],i)=>record(db,id,c.id,source,grade(source,c),Math.round(start+(now-n*20000-start)*(i+1)/tries.length)))
    })
    return entry
  })
}
