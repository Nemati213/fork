// node probe/boss.mjs [runs] [threads]
// One visit of the boss per run: how long he lives among bots, how the prize is shared,
// whether he walks or gets stuck, and what a lone hero can do with him. All heroes are
// led by the bot pilot, so a person will need more time than these numbers say.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {create,createBattle,step,bots,summon} from '../src/world.ts'
import {ARRIVAL,GIANT_HP} from '../src/giant.ts'
import {compile,rivals,samples} from '../src/lab-compiler.ts'
import {distance} from '../src/map.ts'
import {HZ,examples} from '../src/abilities.ts'

const runs=Number(process.argv[2]??32),threads=Number(process.argv[3]??Math.ceil(availableParallelism()/2)),LIMIT=180*HZ
const scenes={
  'бой со сборками':n=>create(examples[n%examples.length]),
  'бой с кодом':n=>createBattle(compile(samples[n%samples.length][1]),rivals()),
  'герой и босс одни':n=>create(examples[n%examples.length]),
}
function visit(scene,n){
  const w=summon(scenes[scene](n)),giant=w.heroes.at(-1)
  w.tick=n*997
  if(scene==='герой и босс одни')for(const h of w.heroes)if(h.id&&!h.giant)h.dead=1e9
  // The fight around the zone is in full swing when he comes.
  giant.dead=ARRIVAL+10*HZ
  const fall={},from={},result={scene,time:0,left:GIANT_HP,killed:0,parts:[],way:0,still:0}
  let born=0,last
  for(let t=0;t<LIMIT;t++){
    const was=giant.dead
    step(w,bots(w,true))
    if(was&&!giant.dead){born=t;from.p=last=giant.p}
    if(!born)continue
    for(const e of w.effects)if(e.kind==='burst'){
      if(e.id===giant.id){result.parts=e.parts.map(([,p])=>p).sort((a,b)=>b-a);result.time=(t-born)/HZ;result.left=0}
      else if(e.source===giant.id){result.killed++;fall[e.id]=(fall[e.id]??0)+1}
    }
    if(!result.left)break
    result.left=giant.hp
    if(t%(5*HZ)===0){result.way+=distance(last,giant.p);if(distance(last,giant.p)<5)result.still++;last=giant.p}
  }
  return result
}
const at=(v,q)=>v.length?+[...v].sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*q))].toFixed(1):'—'
const mean=v=>+(v.reduce((a,b)=>a+b,0)/Math.max(1,v.length)).toFixed(1)
if(isMainThread){
  const jobs=Object.keys(scenes).flatMap(name=>Array.from({length:runs},(_,i)=>[name,i+1]))
  const done=(await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)})
      .once('message',resolve).once('error',reject)
  })))).flat()
  console.log('Один приход босса, до',LIMIT/HZ,'с · прогонов на строку',runs)
  console.table(Object.fromEntries(Object.keys(scenes).map(name=>{
    const all=done.filter(r=>r.scene===name),won=all.filter(r=>!r.left)
    return [name,{'побеждён':won.length,'бой, с':at(won.map(r=>r.time),.5),'дольше всех, с':at(won.map(r=>r.time),1),
      'осталось HP':mean(all.filter(r=>r.left).map(r=>r.left)),'гибелей от босса':mean(all.map(r=>r.killed)),
      'делили приз':mean(won.map(r=>r.parts.length)),'лучшая доля':mean(won.map(r=>r.parts[0])),'прошёл':Math.round(mean(all.map(r=>r.way))),'стоял по 5 с':mean(all.map(r=>r.still))}]
  })))
}else parentPort.postMessage(workerData.map(([scene,n])=>visit(scene,n)))
