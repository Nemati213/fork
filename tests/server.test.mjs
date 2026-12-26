import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {request} from 'node:http'
import {existsSync,mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {createApp} from '../server/app.ts'
import {grader} from '../server/grader.ts'
import {challenges} from '../src/challenges.ts'
import {ENGINE,grade} from '../src/challenge.ts'

const first=challenges.find(t=>t.id==='first-shot')
const task=first.id,wrong=first.starter,good=wrong.replace('energy: 10','energy: 30')
const account={email:'Owner@example.org',name:'Анна',org:'Школа',password:'abcdefgh'}
const origin='https://class.example',day=86400000

function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'fork-class-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

async function start(t,options={}){
  let time=Date.now()
  const db=options.db??new DatabaseSync(':memory:')
  const server=createApp({origin,dist:'dist',proxy:false,now:()=>time,...options,db})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port,url='http://127.0.0.1:'+port
  async function close(){
    if(!server.listening)return
    await new Promise(resolve=>server.close(resolve))
  }
  t.after(async()=>{
    await close()
    if(typeof db!=='string')db.close()
  })
  function client(){
    let cookie=''
    async function call(method,path,body,status=200,extra={}){
      const headers={origin,cookie,...(method==='GET'?{}:{'content-type':'application/json'}),...extra}
      const res=await fetch(url+'/api/'+path,{method,headers,body:JSON.stringify(body)})
      const set=res.headers.get('set-cookie')
      if(set)cookie=set.split(';')[0]
      if(path.endsWith('.csv')&&res.ok)return new TextDecoder('utf-8',{ignoreBOM:true}).decode(await res.arrayBuffer())
      const data=await res.json()
      assert.equal(res.status,status,method+' '+path+' '+(data.error?.message??''))
      if(status>=400){
        assert.ok(data.error.message)
        assert.ok(data.error.code)
      }
      return data
    }
    return {
      get:(path,status)=>call('GET',path,undefined,status),
      post:(path,body,status,headers)=>call('POST',path,body,status,headers),
      patch:(path,body,status)=>call('PATCH',path,body,status),
      del:(path,status)=>call('DELETE',path,undefined,status),
      get cookie(){return cookie},set cookie(value){cookie=value}
    }
  }
  const teacher=client(),student=client()
  async function classroom(body={name:'7 А'}){
    const me=await teacher.post('signup',account)
    const group=await teacher.post('groups',body)
    return {me,group,code:group.code,path:'groups/'+group.id}
  }
  return {teacher,student,client,classroom,db,close,url,port,now:()=>time,advance:ms=>time+=ms}
}

test('регистрация → группа → проверка в симуляции → отчёт и CSV → каскадное удаление',async t=>{
  const {teacher,student,classroom,db,now,advance,client}=await start(t)
  const {me,group,code,path}=await classroom()
  assert.deepEqual(me.user,{id:1,role:'owner',email:'owner@example.org',name:'Анна'})
  assert.equal(me.org.until,now()+14*day)
  assert.deepEqual(me.org.limits,{teachers:1,groups:1,students:15,tasks:3})
  assert.deepEqual(await teacher.get('me'),me)
  assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/)
  assert.deepEqual(group.tasks,challenges.map(t=>t.id))
  assert.equal(group.lastActive,null)
  const nick='=1+1;"Кот"'
  const {student:s}=await student.post('join',{code,nick})
  assert.equal((await student.get('play')).student.key,s.key)
  await client().post('join',{code,nick:'Ира'})
  const bad=await student.post('submit',{task,source:wrong,stars:3,ok:true})
  assert.deepEqual(bad.report,grade(wrong,first))
  assert.equal(bad.cell.ok,false)
  const solved=await student.post('submit',{task,source:good})
  assert.deepEqual(solved.report,grade(good,first))
  assert.equal(solved.cell.ok,true)
  assert.equal(solved.cell.stars,3)
  assert.equal(solved.cell.tries,2)
  advance(1000)
  const broken=await student.post('submit',{task,source:'let x ='})
  assert.equal(broken.report.line,1)
  assert.deepEqual(broken.cell,{...solved.cell,tries:3,last:now()})
  const play=await student.get('play')
  assert.deepEqual(play.sources,{[task]:'let x ='})
  assert.deepEqual(play.cells,{[task]:broken.cell})
  assert.deepEqual(Object.keys(play.tasks[0]).sort(),['id','level','title','topic'])
  const table=await teacher.get(path)
  assert.deepEqual(table.students[0],{id:s.id,nick,created:now()-1000,lastSeen:now(),cells:play.cells})
  assert.equal(table.group.solved,1)
  assert.equal(table.group.students,2)
  assert.deepEqual((await teacher.get('groups')).groups,[table.group])
  const attempts=await teacher.get('students/'+s.id+'/tries?task='+task)
  assert.deepEqual(attempts.tries.map(a=>a.source),['let x =',good,wrong])
  assert.equal(attempts.tries[0].error,broken.report.error)
  assert.equal(db.prepare('SELECT engine FROM attempts').get().engine,ENGINE)
  assert.deepEqual((await student.get('board')).rows,[
    {nick,stars:3,solved:1,energy:30,me:true},{nick:'Ира',stars:0,solved:0,energy:0,me:false}
  ])
  const csv=await teacher.get(path+'/report.csv')
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes(`"'=1+1;""Кот""";3;1;30`))
  await student.get('solutions/'+task,401)
  const installed=existsSync(new URL('../server/solutions.ts',import.meta.url))
  const example=await teacher.get('solutions/'+task,installed?200:404)
  if(installed){
    assert.equal(typeof example.note,'string')
    assert.ok(grade(example.source,first).ok)
  }
  await teacher.del(path)
  await teacher.get(path,404)
  await student.get('play',401)
  assert.equal(db.prepare('SELECT count(*) n FROM attempts').get().n,0)
})

test('каждый маршрут с чужим id отвечает 404, попытки и ключи недоступны',async t=>{
  const {teacher,student,classroom,client}=await start(t)
  const {me,code,path}=await classroom()
  const {student:s}=await student.post('join',{code,nick:'Петя'})
  await student.post('submit',{task,source:good})
  const other=client()
  await other.post('signup',{...account,email:'other@example.org'})
  const pupil='students/'+s.id
  await other.get(path,404)
  await other.patch(path,{open:false},404)
  await other.get(path+'/report.csv',404)
  await other.get(pupil+'/tries?task='+task,404)
  await other.post(pupil+'/key',{},404)
  await other.del(pupil,404)
  await other.del('teachers/'+me.user.id,404)
  await other.del(path,404)
  assert.deepEqual(await other.get('groups'),{groups:[]})
  assert.equal((await teacher.get(path)).group.solved,1)
  await teacher.del(pupil)
  await student.get('play',401)
  assert.equal((await teacher.get(path)).group.students,0)
})

test('нормализация имени, повторный вход, смена ключа и кода, закрытие группы',async t=>{
  const {teacher,student,classroom,client}=await start(t)
  const {code,path}=await classroom()
  const nick='Маша К',other=client()
  const a=await student.post('join',{code,nick:'  Маша   К '})
  assert.equal(a.student.nick,nick)
  const {key,id}=a.student
  for(const bad of [undefined,'0']){
    const r=await other.post('join',{code,nick:'МАША   к',key:bad},409)
    assert.equal(r.error.code,'nick_taken')
  }
  await other.post('join',{code,nick:'Даша',key},404)
  assert.deepEqual(await other.post('join',{code,nick:'маша к',key}),a)
  await other.post('leave')
  await other.get('play',401)
  const changed=await teacher.post('students/'+id+'/key')
  assert.notEqual(changed.key,key)
  await student.get('play',401)
  await other.post('join',{code,nick,key},409)
  const fresh=await teacher.patch(path,{newCode:true,name:'Новая группа',open:false})
  assert.notEqual(fresh.code,code)
  await other.post('join',{code,nick},404)
  await other.post('join',{code:fresh.code,nick:'Катя'},403)
  await teacher.patch(path,{open:true,tasks:[]})
  await other.post('join',{code:fresh.code,nick,key:changed.key})
  await other.post('submit',{task,source:good},404)
  await teacher.patch(path,{tasks:[task,task]},400)
  await teacher.patch(path,{tasks:['bad']},400)
  assert.deepEqual((await other.get('play')).tasks,[])
})

test('лимиты групп, восстановления архива, учеников и учителей',async t=>{
  const {teacher,student,classroom,client,db,advance}=await start(t)
  const {code,path}=await classroom()
  const second=await teacher.post('groups',{name:'Б'},403)
  assert.equal(second.error.code,'plan_limit')
  const user={...account,email:'staff@example.org'}
  await teacher.post('teachers',user,403)
  await teacher.del('teachers/1',400)
  await teacher.patch(path,{archived:true})
  const other=await teacher.post('groups',{name:'Б'})
  await teacher.patch(path,{archived:false},403)
  await teacher.del('groups/'+other.id)
  await teacher.patch(path,{archived:false})
  await Promise.all(Array.from({length:15},(_,i)=>client().post('join',{code,nick:'Ученик '+i})))
  await student.post('join',{code,nick:'Ира'},403)
  db.exec("UPDATE orgs SET plan='school'")
  await student.post('join',{code,nick:'Ира'})
  const invited=await teacher.post('teachers',user)
  assert.deepEqual(invited,{id:2,email:user.email,role:'teacher',name:user.name})
  const staff=client()
  await staff.post('login',user)
  assert.equal((await staff.get('teachers')).teachers.length,2)
  await staff.post('teachers',account,403)
  await staff.del('teachers/1',403)
  await staff.get(path)
  await teacher.del('teachers/'+invited.id)
  await staff.get('me',401)
  db.exec("UPDATE orgs SET plan='solo'")
  for(let i=0;i<4;i++)await teacher.post('groups',{name:'Класс '+i})
  await teacher.post('groups',{name:'Лишняя'},403)
  advance(60000)
  for(let i=16;i<40;i++)await student.post('join',{code,nick:'Ученик '+i})
  await student.post('join',{code,nick:'Лишний'},403)
})

test('на границе срока доступны отчёты и повторный вход, новые действия запрещены',async t=>{
  const {teacher,student,classroom,client,advance}=await start(t)
  const {code,path}=await classroom()
  const {student:{nick,key}}=await student.post('join',{code,nick:'Макс'})
  await student.post('submit',{task,source:good})
  advance(14*day)
  assert.equal((await teacher.get('me')).org.active,false)
  const other=client()
  await other.post('join',{code,nick,key})
  assert.equal((await other.get('play')).cells[task].stars,3)
  for(const result of [
    await teacher.post('groups',{name:'Вторая'},403),
    await client().post('join',{code,nick:'Оля'},403),
    await student.post('submit',{task,source:good},403)
  ])assert.equal(result.error.code,'plan_expired')
  assert.equal((await teacher.get(path)).group.solved,1)
  assert.ok((await teacher.get(path+'/report.csv')).includes('Макс'))
  await teacher.post('billing',{plan:'trial',company:'Школа',contact:'Анна'},400)
  assert.equal((await teacher.post('billing',{plan:'solo',company:'Школа',contact:'Анна'})).status,'new')
})

test('Origin, JSON, имена, размеры, сессии, scrypt и одинаковая ошибка входа',async t=>{
  const {teacher,student,client,url,db}=await start(t)
  await teacher.post('signup',account,403,{origin:'https://elsewhere.test'})
  await teacher.post('signup',account,415,{'content-type':'text/plain'})
  await teacher.post('signup',{...account,password:'1234567'},400)
  await teacher.post('signup',{...account,org:'А\nБ'},400)
  await teacher.post('signup',{...account,pad:'я'.repeat(17000)},413)
  const post=body=>fetch(url+'/api/signup',{method:'POST',headers:{origin,'content-type':'application/json'},body})
  assert.equal((await post('{')).status,400)
  assert.equal((await post('null')).status,400)
  const res=await post(JSON.stringify(account))
  assert.equal(res.status,200)
  const cookie=res.headers.get('set-cookie')
  for(const text of ['fork_t=','HttpOnly','Secure','SameSite=Strict','Path=/'])assert.ok(cookie.includes(text))
  teacher.cookie=cookie.split(';')[0]
  const token=teacher.cookie.split('=')[1]
  assert.equal(db.prepare('SELECT hash FROM sessions').get().hash,createHash('sha256').update(token).digest('hex'))
  const another=client()
  await another.post('signup',account,409)
  await another.post('signup',{...account,email:'two@example.org'})
  const passwords=db.prepare('SELECT password FROM teachers').all().map(row=>row.password)
  assert.notEqual(passwords[0],passwords[1])
  assert.ok(passwords.every(hash=>hash!==account.password))
  assert.equal(db.prepare('SELECT count(*) n FROM orgs').get().n,2)
  const {code,id}=await teacher.post('groups',{name:'Тест'})
  await teacher.patch('groups/'+id,{name:'Тест\u0000'},400)
  await student.post('join',{code,nick:'\tФормула'},400)
  await student.post('join',{code,nick:'Ира'})
  await student.post('submit',{task,source:'a'.repeat(8193)},413)
  await student.post('submit',{task,source:'a'.repeat(8192)})
  await teacher.post('logout',{},403,{origin:'null'})
  await teacher.post('logout')
  teacher.cookie=cookie.split(';')[0]
  await teacher.get('me',401)
  const wrongPassword=await teacher.post('login',{...account,password:'incorrect'},401)
  assert.deepEqual(await teacher.post('login',{...account,email:'no@example.org'},401),wrongPassword)
  await teacher.post('login',account)
  assert.equal((await teacher.get('me')).org.id,1)
})

test('скользящая минута для submit по ученику, для login, signup и join по IP',async t=>{
  const {student,classroom,client,advance}=await start(t)
  const {code}=await classroom()
  const {student:s}=await student.post('join',{code,nick:'Аня'})
  const again=client()
  await again.post('join',{code,nick:s.nick,key:s.key})
  for(let i=0;i<20;i++)await student.post('submit',{task,source:'let x ='})
  advance(59999)
  await again.post('submit',{task,source:good},429)
  const other=client()
  await other.post('join',{code,nick:'Боря'})
  await other.post('submit',{task,source:good})
  advance(1)
  await again.post('submit',{task,source:good})
  for(const [route,n] of [['signup',10],['login',20],['join',60]]){
    for(let i=0;i<n;i++)await other.post(route,{},400)
    await other.post(route,{},429,{'x-forwarded-for':'192.0.2.1'})
  }
  // Guessing many different codes still hits the shared limit of 300.
  for(let i=0;i<238;i++)await other.post('join',{code:'Q'+i,nick:'Вор'},404)
  await other.post('join',{code,nick:'Вор'},429)
})

test('доверие к адресу прокси включается отдельно',async t=>{
  const {teacher}=await start(t,{proxy:true})
  for(let i=0;i<10;i++)await teacher.post('signup',{},400,{'x-forwarded-for':'192.0.2.1'})
  await teacher.post('signup',{},429,{'x-forwarded-for':'192.0.2.1'})
  await teacher.post('signup',{},400,{'x-forwarded-for':'192.0.2.2'})
})

test('статика, заголовки и сырые пути без нормализации клиентом',async t=>{
  const dir=temp(t),dist=join(dir,'dist')
  mkdirSync(join(dist,'assets'),{recursive:true})
  const pages={'/':'class','/arena':'index','/play':'play','/teacher':'teacher'}
  for(const name of Object.values(pages))writeFileSync(join(dist,name+'.html'),name)
  writeFileSync(join(dir,'secret.js'),'secret')
  writeFileSync(join(dist,'assets','app-AB12_cd3.js'),'ok')
  const {url,port}=await start(t,{dist})
  assert.deepEqual(await (await fetch(url+'/healthz')).json(),{ok:true})
  for(const [path,name] of Object.entries(pages)){
    const res=await fetch(url+path+'?hello')
    assert.equal(await res.text(),name)
    assert.equal(res.headers.get('cache-control'),'no-store')
    assert.equal(res.headers.get('x-content-type-options'),'nosniff')
    assert.equal(res.headers.get('referrer-policy'),'no-referrer')
    const csp=res.headers.get('content-security-policy')
    assert.match(csp,/script-src 'self';/)
    assert.match(csp,/style-src 'self' 'unsafe-inline'/)
    assert.match(csp,/frame-ancestors 'none'/)
  }
  const asset=await fetch(url+'/assets/app-AB12_cd3.js')
  assert.match(asset.headers.get('cache-control'),/immutable/)
  for(const path of ['/../secret.js','/%2e%2e/secret.js','/assets/..%2f..%2fsecret.js','/..%5csecret.js',
    '//secret.js','/%00','/%','/C:/secret.js','/server/solutions.ts']){
    const req=request({host:'127.0.0.1',port,path})
    req.end()
    const [res]=await once(req,'response')
    res.resume()
    assert.equal(res.statusCode,404,path)
  }
})

test('файловая база переживает перезапуск, администратор меняет тариф и создаёт копию',async t=>{
  const dir=temp(t),db=join(dir,'data','fork.sqlite'),backup=join(dir,"test's copy.sqlite")
  const admin=(...args)=>execFileSync(process.execPath,['server/admin.ts',...args],{
    env:{...process.env,FORK_DB:db},encoding:'utf8'
  })
  const a=await start(t,{db})
  const {code,me,path}=await a.classroom()
  await a.student.post('join',{code,nick:'Ева'})
  await a.student.post('submit',{task,source:good})
  const invoice=await a.teacher.post('billing',{plan:'school',company:'Школа',contact:'order@example.org'})
  await a.close()
  const b=await start(t,{db})
  try{
    b.teacher.cookie=a.teacher.cookie
    b.student.cookie=a.student.cookie
    assert.deepEqual(await b.teacher.get('me'),me)
    assert.equal((await b.student.get('play')).sources[task],good)
    assert.equal((await b.teacher.get(path)).group.solved,1)
    assert.ok(admin('orgs').includes('owner@example.org'))
    admin('plan',String(me.org.id),'school','30')
    assert.equal((await b.teacher.get('me')).org.plan,'school')
    assert.ok(admin('invoices').includes('order@example.org'))
    admin('invoice',String(invoice.id),'paid')
    admin('backup',backup)
    const copy=new DatabaseSync(backup)
    try{
      assert.equal(copy.prepare('PRAGMA user_version').get().user_version,2)
      assert.equal(copy.prepare('SELECT status FROM invoices').get().status,'paid')
      assert.equal(copy.prepare('SELECT source FROM attempts').get().source,good)
    }finally{copy.close()}
  }finally{await b.close()}
})

test('зависший поток прерывается через 3 с, очередь ограничена и продолжает работу',async t=>{
  const fixture=`import {parentPort,threadId} from 'node:worker_threads'
    parentPort.on('message',({task})=>{
      if(task==='hang')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0)
      parentPort.postMessage({report:threadId})
    })`
  const queue=grader(new URL('data:text/javascript,'+encodeURIComponent(fixture)))
  t.after(()=>queue.close())
  const before=await queue.grade('','ping'),startTime=Date.now()
  const timeout=assert.rejects(queue.grade('','hang'),{status:503,code:'timeout'})
  const pending=Array.from({length:64},()=>queue.grade('','ping'))
  assert.throws(()=>queue.grade('','ping'),{status:503,code:'busy'})
  await timeout
  assert.ok(Date.now()-startTime>=2900)
  const after=await Promise.all(pending)
  assert.ok(after.every(id=>id!==before))
})

test('при равных звёздах решают энергия и команды, в истории только последние 50',async t=>{
  const {classroom,student,teacher,db,now}=await start(t)
  const {code,path}=await classroom({name:'А',tasks:[task]})
  const {student:s}=await student.post('join',{code,nick:'Ира'})
  const insert=db.prepare(`INSERT INTO attempts(student,task,source,ok,stars,energy,ops,passed,total,error,engine,created)
    VALUES (?,?,?,1,?,?,?,2,2,'',?,?)`)
  insert.run(s.id,task,'best',3,20,2,ENGINE,now())
  insert.run(s.id,task,'more commands',3,20,3,ENGINE,now())
  insert.run(s.id,task,'more energy',3,25,1,ENGINE,now())
  for(let i=0;i<55;i++)insert.run(s.id,task,'last '+i,2,10,1,ENGINE,now())
  const play=await student.get('play')
  assert.deepEqual(play.cells[task],{tries:58,ok:true,stars:3,energy:20,ops:2,passed:2,total:2,last:now(),error:''})
  assert.equal(play.sources[task],'last 54')
  const {tries}=await teacher.get('students/'+s.id+'/tries?task='+task)
  assert.equal(tries.length,50)
  assert.equal(tries.at(-1).source,'last 5')
  assert.equal((await teacher.get(path)).group.solved,1)
  await teacher.patch(path,{tasks:[]})
  assert.deepEqual((await student.get('play')).cells,{})
  assert.equal((await teacher.get(path)).group.solved,0)
  await teacher.patch(path,{tasks:[task]})
  assert.deepEqual((await student.get('play')).cells,play.cells)
})

test('500 без текста исключения в ответе и журнале',async t=>{
  const {teacher,db,classroom}=await start(t)
  await classroom()
  const token=teacher.cookie.split('=')[1]
  const log=t.mock.method(console,'error',()=>{})
  const fault=t.mock.method(db,'prepare',()=>{throw new Error('test-db '+account.password+' '+token)})
  const result=await teacher.get('me',500)
  fault.mock.restore()
  assert.equal(result.error.code,'internal')
  assert.equal(log.mock.callCount(),1)
  const output=JSON.stringify([result,log.mock.calls[0].arguments])
  for(const secret of ['test-db',account.password,token])assert.ok(!output.includes(secret))
  await teacher.get('me')
})
