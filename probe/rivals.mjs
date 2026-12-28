// node probe/rivals.mjs [rocket|still|idle] [runs] [threads] [mixed]
// mixed compares the constant five rivals with another company in every battle.
// The same seeds and pilot face each lineup. Like newcomer.mjs, the stationary
// novice shoots with a delay and a wide aim error, without walking or dodging.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {createBattle,bots,step} from '../src/world.ts'
import {compile,lineup,starter,rivals} from '../src/lab-compiler.ts'
import {HZ,idle} from '../src/abilities.ts'
import {along,angle,distance,obstruction} from '../src/map.ts'

const passive=process.argv[2]==='idle',still=process.argv[2]==='still'
const runs=Number(process.argv[3]??12),threads=Number(process.argv[4]??4),mixed=process.argv[5]==='mixed'
const rocket=compile(starter),opponents=rivals(),ticks=180*HZ

function play([seed,after]){
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
  let other=seed
  const deal=()=>((other=Math.imul(other,1664525)+1013904223>>>0)/2**32)
  const w=createBattle(rocket,after?mixed?rivals(lineup(deal)):opponents:mixed?opponents:[]),me=w.heroes[0]
  let aim=0,dir=0,cursor,look=0,turn=0,up=0,next=0,deaths=0,first=180
  for(let t=0;t<ticks;t++){
    if(!passive&&!me.dead&&t>=look){
      look=t+(still?36:12)
      const seen=w.heroes.filter(h=>h.id&&!h.dead&&!h.shield&&Math.abs(h.p.x-me.p.x)<600&&
        Math.abs(h.p.y-me.p.y)<440&&obstruction(me.p,h.p,8)===Infinity)
      const target=seen.sort((a,b)=>distance(a.p,me.p)-distance(b.p,me.p))[0]
      if(t>=turn){
        turn=t+30+Math.round(rnd()*60)
        dir=target?angle(me.p,target.p)+(me.hp<45?Math.PI:rnd()<.5?1.3:-1.3):rnd()*7
      }
      aim=target?angle(me.p,target.p)+(rnd()+rnd()-1)*(still?14:5)*Math.PI/90:dir
      const gap=target?distance(me.p,target.p):320
      cursor=along(me.p,aim,gap)
      if(t>=next&&me.energy>=40&&(target||still)){
        up=t+(still?1:Math.max(6,Math.min(55,Math.round((gap-50)*HZ/220))))
        next=still?t+36+Math.round(rnd()*48):Math.max(t+42,up+2)
      }
    }
    const input={aim,cursor,x:still?0:Math.cos(dir),y:still?0:Math.sin(dir),fire:t<up,dash:false}
    step(w,{0:passive||me.dead?idle:input,...bots(w)})
    if(w.effects.some(e=>e.kind==='burst'&&!e.id)){
      if(!deaths++)first=w.tick/HZ
    }
  }
  return {after,first,deaths,kills:me.kills}
}

if(isMainThread){
  const jobs=Array.from({length:runs},(_,i)=>[false,true].map(after=>[(i+1)*7919,after])).flat()
  const results=(await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)})
      .once('message',resolve).once('error',reject)
  })))).flat()
  console.log(passive?'Без ввода':still?'Стоит и стреляет':'Управляемая ракета',runs,'боёв по 180 с')
  for(const after of [false,true]){
    const rows=results.filter(r=>r.after===after)
    const sum=k=>rows.reduce((n,r)=>n+r[k],0)
    const times=rows.map(r=>r.first).sort((a,b)=>a-b)
    console.log(mixed?after?'Разный состав':'Постоянный состав':after?'После':'До','· гибели',sum('deaths'),'· победы',sum('kills'),'· первая гибель, с',
      (sum('first')/runs).toFixed(2),'в среднем, по боям',times.map(t=>t.toFixed(1)).join(' '))
  }
}else parentPort.postMessage(workerData.map(play))
