import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {hashed} from './auth.ts'
import {database,day,limits,transaction} from './db.ts'
import {demo} from './demo.ts'

function positive(input:string){
  const n=Number(input)
  if(!Number.isSafeInteger(n)||n<=0)throw new Error('Ожидается положительное целое число')
  return n
}

async function admin(){
  const [command,...args]=process.argv.slice(2)
  const db=database(process.env.FORK_DB??'data/fork.sqlite')
  try{
    if(command==='orgs'&&!args.length){
      const rows=db.prepare(`SELECT o.id,o.name,o.plan,o.until,t.email FROM orgs o
        JOIN teachers t ON o.id=t.org WHERE t.role='owner' ORDER BY o.id`).all()
      console.table(rows.map(o=>({...o,until:new Date(Number(o.until)).toISOString()})))
    }else if(command==='plan'&&args.length===3){
      const id=positive(args[0]),plan=args[1],until=Date.now()+positive(args[2])*day
      if(!Object.hasOwn(limits,plan)||until>8640000000000000)throw new Error('Проверьте тариф и срок')
      if(!db.prepare('UPDATE orgs SET plan=?,until=? WHERE id=?').run(plan,until,id).changes)
        throw new Error('Организация не найдена')
      console.log(id,plan,new Date(until).toISOString())
    }else if(command==='invoices'&&!args.length){
      console.table(db.prepare('SELECT * FROM invoices ORDER BY id DESC').all())
    }else if(command==='invoice'&&args.length===2){
      const id=positive(args[0]),status=args[1]
      if(!['new','sent','paid','cancelled'].includes(status))throw new Error('Проверьте статус')
      if(!db.prepare('UPDATE invoices SET status=? WHERE id=?').run(status,id).changes)
        throw new Error('Заявка не найдена')
      console.log(id,status)
    }else if(command==='backup'&&args.length===1&&args[0]){
      db.prepare('VACUUM INTO ?').run(args[0])
      console.log('Копия сохранена',args[0])
    }else if(command==='password'&&args.length===1){
      const row=db.prepare('SELECT id FROM teachers WHERE email=?').get(args[0].trim().toLowerCase())
      if(!row)throw new Error('Учитель не найден')
      const password=randomBytes(9).toString('base64url'),stored=await hashed(password)
      transaction(db,()=>{
        db.prepare('UPDATE teachers SET password=? WHERE id=?').run(stored,row.id)
        db.prepare('DELETE FROM sessions WHERE teacher=?').run(row.id)
      })
      console.log('Временный пароль',password)
    }else if(command==='export-org'&&args.length===2){
      const id=positive(args[0]),org=db.prepare('SELECT * FROM orgs WHERE id=?').get(id)
      if(!org)throw new Error('Организация не найдена')
      const all=(sql:string)=>db.prepare(sql).all(id)
      const data={org,teachers:all('SELECT id,name,email,role FROM teachers WHERE org=?'),
        groups:all('SELECT * FROM groups WHERE org=?'),tasks:all('SELECT * FROM tasks WHERE org=?'),
        invoices:all('SELECT * FROM invoices WHERE org=?'),
        students:all('SELECT s.id,s.grp,s.nick,s.created,s.lastSeen FROM students s JOIN groups g ON g.id=s.grp WHERE g.org=?'),
        attempts:all('SELECT a.* FROM attempts a JOIN students s ON s.id=a.student JOIN groups g ON g.id=s.grp WHERE g.org=?')}
      writeFileSync(args[1],JSON.stringify(data,null,1),{flag:'wx'})
      console.log('Выгружено',args[1])
    }else if(command==='delete-org'&&args.length===2){
      // The exact name protects from a mistyped number.
      if(!db.prepare('DELETE FROM orgs WHERE id=? AND name=?').run(positive(args[0]),args[1]).changes)
        throw new Error('Номер и точное название не совпали, ничего не удалено')
      console.log('Удалено',args[1])
    }else if(command==='demo'&&args.length===1){
      const password=randomBytes(9).toString('base64url')
      console.log('Группа',await demo(db,args[0],password,Date.now()))
      console.log('Вход',args[0],'пароль',password)
    }else throw new Error('Команды: orgs | plan <orgId> <trial|solo|school> <дней> | invoices | invoice <id> <new|sent|paid|cancelled> | backup <файл> | password <почта> | export-org <orgId> <файл> | delete-org <orgId> <точное название> | demo <почта>')
  }finally{
    db.close()
  }
}

try{await admin()}
catch(e){
  console.error(e instanceof Error?e.message:'Ошибка команды')
  process.exitCode=1
}
