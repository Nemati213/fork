import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createApp} from '../server/app.ts'
import {database} from '../server/db.ts'
import {challenges} from '../src/challenges.ts'

const origin='https://class.example',first=challenges[0]
const shot=e=>`let shot\non.press("LMB", () => {\n  shot = projectile.create({speed: 300, energy: ${e}})\n})`
const own=()=>({title:'Своя',topic:'Тема',level:1,story:'Попади',hint:'Энергия',starter:shot(5),par:{energy:30,ops:1},
  scenes:[{name:'Одна',hero:{x:-145,y:40},targets:{1:{x:205,y:40}},duration:2500,
    keys:[{t:0,cursor:{x:205,y:40}},{t:200,fire:true},{t:300,fire:false}],goals:[{kind:'damage',target:1,min:30}]}]})
async function start(t){
  const db=new DatabaseSync(':memory:'),app=createApp({db,dist:'dist',origin,proxy:false})
  await once(app.listen(0,'127.0.0.1'),'listening')
  t.after(()=>new Promise(ok=>app.close(ok)))
  return {db,client:()=>{
    let cookie=''
    return async(method,path,body,status=200)=>{
      const r=await fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{method,
        headers:{origin,cookie,...(body?{'content-type':'application/json'}:{})},body:body&&JSON.stringify(body)})
      cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie
      const data=path.endsWith('csv')?await r.text():await r.json()
      assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(data).slice(0,200))
      return data
    }
  }}
}
const signup=(call,n)=>call('POST','signup',{org:'Школа '+n,name:'Учитель',email:n+'@example.test',password:'local-test-'+n})

test('unsolved cells show the latest try and failures do not cost a place',async t=>{
  const {client}=await start(t),teacher=client(),ann=client(),bob=client()
  await signup(teacher,1)
  const second=challenges[1]?.id
  const g=await teacher('POST','groups',{name:'А',tasks:second?[first.id,second]:[first.id]})
  await ann('POST','join',{code:g.code,nick:'Аня'})
  await bob('POST','join',{code:g.code,nick:'Боря'})
  await ann('POST','submit',{task:first.id,source:'let a\nfetch("x")'})
  await ann('POST','submit',{task:first.id,source:shot(20)})
  const cell=(await ann('GET','play')).cells[first.id]
  assert.deepEqual([cell.ok,cell.error,cell.energy,cell.tries],[false,'',20,2])
  await bob('POST','submit',{task:first.id,source:shot(30)})
  await ann('POST','submit',{task:first.id,source:shot(30)})
  // Ann keeps experimenting with an expensive wrong idea on the next task.
  if(second)await ann('POST','submit',{task:second,source:shot(1)})
  const {rows}=await ann('GET','board')
  assert.deepEqual(rows.map(r=>[r.nick,r.stars,r.solved,r.energy]),[['Аня',3,1,30],['Боря',3,1,30]])
})

test('a school builds, assigns, edits and removes its own task, other schools never see it',async t=>{
  const {client}=await start(t),teacher=client(),rival=client(),kid=client()
  await signup(teacher,1);await signup(rival,2)
  await teacher('POST','tasks',{task:own(),solution:shot(10)},400)
  await teacher('POST','tasks',{task:{...own(),starter:shot(30)},solution:shot(30)},400)
  const {task,report}=await teacher('POST','tasks',{task:own(),solution:shot(30)})
  assert.deepEqual([task.id,report.stars],['own-1',3])
  assert.equal((await rival('GET','tasks')).tasks.length,0)
  await rival('PATCH','tasks/own-1',{task:own(),solution:shot(30)},404)
  await rival('DELETE','tasks/own-1',{},404)
  await rival('GET','solutions/own-1',undefined,404)
  await rival('POST','groups',{name:'Чужая',tasks:['own-1']},400)
  const g=await teacher('POST','groups',{name:'А',tasks:['own-1',first.id]})
  await kid('POST','join',{code:g.code,nick:'Аня'})
  const play=await kid('GET','play')
  assert.deepEqual(play.tasks.map(x=>x.title),['Своя',first.title])
  assert.equal(play.custom.length,1)
  assert.equal(JSON.stringify(play).includes('solution'),false)
  assert.equal((await kid('POST','submit',{task:'own-1',source:shot(30)})).report.ok,true)
  assert.match(await teacher('GET','groups/'+g.id+'/report.csv'),/Своя/)
  assert.equal((await teacher('GET','solutions/own-1')).source,shot(30))
  await teacher('PATCH','tasks/own-1',{task:{...own(),title:'Новая'},solution:shot(31)})
  assert.equal((await teacher('GET','groups/'+g.id)).tasks[0].title,'Новая')
  for(let i=0;i<2;i++)await teacher('POST','tasks',{task:own(),solution:shot(30)})
  assert.equal((await teacher('POST','tasks',{task:own(),solution:shot(30)},403)).error.code,'plan_limit')
  await teacher('DELETE','tasks/own-1',{})
  assert.deepEqual((await teacher('GET','groups/'+g.id)).group.tasks,[first.id])
  await kid('POST','submit',{task:'own-1',source:shot(30)},404)
})

test('password change needs the old one and signs out other devices',async t=>{
  const {client}=await start(t),here=client(),there=client()
  await signup(here,1)
  await there('POST','login',{email:'1@example.test',password:'local-test-1'})
  await here('POST','password',{old:'wrong-one',new:'local-test-9'},403)
  await here('POST','password',{old:'local-test-1',new:'short'},400)
  await here('POST','password',{old:'local-test-1',new:'local-test-9'})
  await here('GET','me')
  await there('GET','me',undefined,401)
  await there('POST','login',{email:'1@example.test',password:'local-test-1'},401)
  await there('POST','login',{email:'1@example.test',password:'local-test-9'})
})

test('a database from the first release is upgraded with its data',()=>{
  const db=new DatabaseSync(':memory:')
  database(db)
  db.exec("DROP TABLE tasks; PRAGMA user_version=1; INSERT INTO orgs VALUES (1,'Школа','solo',5)")
  database(db)
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,2)
  assert.equal(db.prepare('SELECT name FROM orgs').get().name,'Школа')
  assert.equal(db.prepare('SELECT count(*) AS n FROM tasks').get().n,0)
  db.exec('PRAGMA user_version=9')
  assert.throws(()=>database(db),/более новой/)
})

test('admin builds a demo school, exports without secrets and deletes only by exact name',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'fork-school-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const env={...process.env,FORK_DB:join(dir,'base.sqlite')}
  const admin=(...args)=>execFileSync(process.execPath,['server/admin.ts',...args],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']})
  assert.match(admin('demo','demo@example.test'),/Группа [A-Z0-9]{6}/)
  const file=join(dir,'school.json')
  admin('export-org','1',file)
  const text=readFileSync(file,'utf8'),data=JSON.parse(text)
  assert.equal(data.students.length,12)
  assert.ok(data.attempts.some(a=>a.ok)&&data.attempts.some(a=>!a.ok))
  assert.ok(!/"(password|key|hash)"/.test(text))
  assert.throws(()=>admin('export-org','1',file))
  assert.match(admin('password','demo@example.test'),/Временный пароль \S{12}/)
  assert.throws(()=>admin('delete-org','1','Не то'))
  admin('delete-org','1','Пример')
  const db=new DatabaseSync(env.FORK_DB)
  for(const table of ['orgs','teachers','groups','students','attempts'])
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0,table)
  db.close()
})

test('the local address works by both names, a public one only by its own',async t=>{
  for(const [own,status] of [['http://127.0.0.1:8787',401],['https://class.example',403]]){
    const app=createApp({db:':memory:',dist:'dist',origin:own,proxy:false})
    await once(app.listen(0,'127.0.0.1'),'listening')
    t.after(()=>app.close())
    const send=from=>fetch('http://127.0.0.1:'+app.address().port+'/api/login',{method:'POST',
      headers:{origin:from,'content-type':'application/json'},body:JSON.stringify({email:'a@b.co',password:'local-test-0'})})
    assert.equal((await send('http://localhost:8787')).status,status)
    assert.equal((await send(own)).status,401)
    assert.equal((await send('http://evil.example')).status,403)
  }
})

test('closed entry stops newcomers only, two classes can enter from one address',async t=>{
  const {client}=await start(t)
  const codes=[]
  for(const n of [1,2]){
    const teacher=client()
    await signup(teacher,n)
    const g=await teacher('POST','groups',{name:'А'})
    codes.push(g.code)
    if(n===1){
      const {student}=await client()('POST','join',{code:g.code,nick:'Аня'})
      await teacher('PATCH','groups/'+g.id,{open:false})
      await client()('POST','join',{code:g.code,nick:'Новый'},403)
      await client()('POST','join',{code:g.code,nick:'Аня',key:student.key})
    }
  }
  // One class reaching its limit must not block the other.
  for(let i=0;i<57;i++)await client()('POST','join',{code:codes[0],nick:'Новый'},403)
  assert.equal((await client()('POST','join',{code:codes[0],nick:'Новый'},429)).error.code,'rate_limit')
  await client()('POST','join',{code:codes[1],nick:'Боря'})
})
