// Whole class submits at once. Run by hand: node tests/class-load.mjs [students] [rounds]
import {createApp} from '../server/app.ts'
import {challenges} from '../src/challenges.ts'
import {solutions} from '../server/solutions.ts'

const [students=40,rounds=5]=process.argv.slice(2).map(Number)
const origin='http://class.test'
const app=createApp({db:':memory:',dist:'dist',origin,proxy:true})
await new Promise(ok=>app.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+app.address().port+'/api/'
let ip=0
async function call(path,body,cookie='',method=body?'POST':'GET'){
  const r=await fetch(base+path,{method,headers:{origin,cookie,'content-type':'application/json','x-forwarded-for':'10.0.0.'+(++ip%250)},
    body:body&&JSON.stringify(body)})
  return {status:r.status,data:await r.json(),cookie:(r.headers.get('set-cookie')??'').split(';')[0]}
}
const owner=await call('signup',{org:'Нагрузка',name:'Тест',email:'load@example.test',password:'local-test-only'})
const group=await call('groups',{name:'Класс'},owner.cookie)
const joined=[]
for(let i=0;i<Math.min(students,15);i++)joined.push((await call('join',{code:group.data.code,nick:'Ученик '+i})).cookie)
const tasks=challenges.filter(c=>solutions[c.id])
const times=[],codes={}
const start=performance.now()
// The trial allows 15 students, so larger classes reuse sessions with parallel requests.
for(let round=0;round<rounds;round++)await Promise.all(Array.from({length:students},async(_,i)=>{
  const task=tasks[(round+i)%tasks.length].id,t=performance.now()
  const r=await call('submit',{task,source:solutions[task].source},joined[i%joined.length])
  times.push(performance.now()-t)
  codes[r.status]=(codes[r.status]??0)+1
}))
times.sort((a,b)=>a-b)
const at=q=>Math.round(times[Math.min(times.length-1,Math.floor(times.length*q))])
console.log({students,rounds,codes,seconds:+((performance.now()-start)/1000).toFixed(1),p50:at(.5),p95:at(.95),max:at(1)})
app.close()
