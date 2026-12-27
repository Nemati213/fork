// node probe/answers.mjs [starts] [threads]
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {bots,create,labState,step} from '../src/world.ts'
import {compile,kind,samples} from '../src/lab-compiler.ts'
import {along} from '../src/map.ts'
import {HZ} from '../src/abilities.ts'

const programs=samples.map(([,source])=>compile(source))
const names=samples.map(([name])=>name)
const starts=Number(process.argv[2]??48),threads=Math.min(4,Number(process.argv[3]??4))

function duel(a,b,i){
  // The round keeps both pilots near the centre, with no crates or learning handicap.
  const w=create(undefined,'round')
  w.heroes.length=2
  w.gems=[]
  w.tick=i*71%(82*HZ)
  w.rivals={0:names[a],1:names[b]}
  w.codes={0:labState(programs[a]),1:labState(programs[b])}
  const r=65+i*73%175,angle=(i%5-2)*.24
  for(const h of w.heroes)h.p=along({x:0,y:0},angle,h.id?r:-r)
  const [left,right]=w.heroes
  for(let t=0;t<8*HZ&&!left.dead&&!right.dead;t++)step(w,bots(w,true))
  // A timeout with equal health or a double kill is half a point each.
  return (1+Math.sign(left.hp-right.hp))/2
}

function pair([a,b]){
  let score=0
  for(let i=0;i<starts;i++)score+=duel(a,b,i)+1-duel(b,a,i)
  return [a,b,score/(2*starts)]
}

if(isMainThread){
  const jobs=names.flatMap((_,a)=>names.slice(0,a).map((_,b)=>[a,b]))
  const scores=names.map(()=>names.map(()=>.5))
  const rows=await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)})
      .once('message',resolve).once('error',reject)
  })))
  for(const [a,b,score] of rows.flat()){
    scores[a][b]=score
    scores[b][a]=1-score
  }
  console.log(jobs.length*2*starts,'дуэлей, очки в % за победы и половину ничьих')
  const groups=Object.groupBy([...programs.keys()],i=>kind(programs[i]))
  for(const [group,ids] of Object.entries(groups)){
    console.log(group,ids.map(i=>names[i]).join(', '))
    const ranked=scores.map((row,i)=>[names[i],ids.reduce((sum,j)=>sum+row[j],0)*100/ids.length])
    console.log(ranked.sort((a,b)=>b[1]-a[1]).slice(0,6).map(([name,n])=>name+' '+n.toFixed(1)).join(' · '))
  }
}else parentPort.postMessage(workerData.map(pair))
