// node probe/answering.mjs [battles] [threads]. Do the answers of the rivals matter?
// Hero 0 is played by the bot pilot with one program for three minutes, or changes it
// for another kind after the first one. The same starts with and without answers.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {bots,changeProgram,createBattle,step} from '../src/world.ts'
import {rivals} from '../src/lab-compiler.ts'
import {LEARNING} from '../src/bots.ts'
import {HZ} from '../src/abilities.ts'

const pool=rivals(),battles=Number(process.argv[2]??12),threads=Math.min(4,Number(process.argv[3]??4))
const plans=[['Самонаведение'],['Воронка'],['Дрон-стрелок'],['Узкий веер'],['Самонаведение','Воронка'],['Дрон-стрелок','Зеркальный щит']]
function play([plan,seed,on]){
  const at=name=>pool.find(r=>r.name===name),names=plans[plan]
  const w=createBattle(at(names[0]).program,pool),me=w.heroes[0]
  // Other starts: the battle warms up without the hero for a different time.
  for(let t=0;t<seed*37;t++)step(w,bots(w))
  me.kills=LEARNING
  if(!on)delete w.pool
  const kills=[0,0,0],deaths=[0,0,0],mine=[0,0,0]
  let name=names[0],swaps=0
  for(let t=0;t<180*HZ;t++){
    const minute=Math.floor(t/(60*HZ))
    if(t===60*HZ&&names[1]){name=names[1];changeProgram(w,at(name).program)}
    w.rivals[0]=name
    const input=bots(w,true)
    delete w.rivals[0]
    step(w,input)
    if(w.answered?.tick===w.tick)swaps++
    for(const e of w.effects)if(e.kind==='burst'){
      if(!e.id)deaths[minute]++
      else if(e.source===0){kills[minute]++;if(w.rivals[e.id])mine[minute]++}
    }
  }
  return {plan,on,kills,deaths,mine,swaps}
}
if(isMainThread){
  const jobs=plans.flatMap((_,plan)=>Array.from({length:battles},(_,i)=>[[plan,i,false],[plan,i,true]]).flat())
  const rows=(await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)}).once('message',resolve).once('error',reject)
  })))).flat()
  console.log(battles+' боёв по 3 минуты. По минутам на бой: победы, из них над ботами с программой, гибели')
  for(const [plan,names] of plans.entries())for(const on of [false,true]){
    const mine=rows.filter(r=>r.plan===plan&&r.on===on),avg=key=>[0,1,2].map(m=>(mine.reduce((n,r)=>n+r[key][m],0)/battles).toFixed(2)).join(' ')
    console.log((names.join(' → ')+(on?' · с ответами':' · без ответов')).padEnd(46),avg('kills'),'|',avg('mine'),'|',avg('deaths'),'| смен',(mine.reduce((n,r)=>n+r.swaps,0)/battles).toFixed(1))
  }
}else parentPort.postMessage(workerData.map(play))
