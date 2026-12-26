import {database,day,limits} from './db.ts'

function positive(input:string){
  const n=Number(input)
  if(!Number.isSafeInteger(n)||n<=0)throw new Error('Ожидается положительное целое число')
  return n
}

function admin(){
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
    }else throw new Error('Команды: orgs | plan <orgId> <trial|solo|school> <дней> | invoices | invoice <id> <new|sent|paid|cancelled> | backup <файл>')
  }finally{
    db.close()
  }
}

try{admin()}
catch(e){
  console.error(e instanceof Error?e.message:'Ошибка команды')
  process.exitCode=1
}
