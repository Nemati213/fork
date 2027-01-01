// node probe/newcomer.mjs [runs] [free|round] [threads]
// How the first minutes go for people who have never played. Scripted pilots of
// different skill see only what is on the screen and react late. They do not
// replace people, they show whether the opening is survivable at all.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {create,step,bots,summon} from '../src/world.ts'
import {angle,distance,obstruction} from '../src/map.ts'
import {HZ,idle} from '../src/abilities.ts'

const runs=Number(process.argv[2]??60),mode=process.argv[3]??'free',threads=Number(process.argv[4]??5)
const TICKS=(mode==='round'?90:120)*HZ
function random(seed){
  return ()=>{
    seed=seed+0x6D2B79F5|0
    let t=Math.imul(seed^seed>>>15,1|seed)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/2**32
  }
}
// late — seconds between seeing and acting, miss — aim error in degrees,
// rate — volleys per second, wait — seconds before the first deliberate step.
const pilots={
  'стоит и стреляет':{late:.6,miss:14,rate:1,wait:Infinity},
  'осваивается':{late:.5,miss:12,rate:1.2,wait:2.5},
  'играл в похожее':{late:.3,miss:7,rate:2,wait:.5,dash:true},
}
function pilot(style,rnd){
  let dir=rnd()*7,turn=0,shot=style.late,aim=0,look=0
  return (w,t)=>{
    const me=w.heroes[0],s=t/HZ
    if(me.dead)return {...idle,aim}
    if(s>=look){
      look=s+style.late
      const seen=w.heroes.filter(h=>h.id&&!h.dead&&Math.abs(h.p.x-me.p.x)<600&&Math.abs(h.p.y-me.p.y)<440&&obstruction(me.p,h.p,8)===Infinity)
        .sort((a,b)=>distance(a.p,me.p)-distance(b.p,me.p))
      if(seen.length)aim=angle(me.p,seen[0].p)+(rnd()+rnd()-1)*style.miss*Math.PI/90
      else aim=dir
      if(s>=turn){
        turn=s+.5+rnd()
        // Hurt people run, others stroll sideways or closer.
        dir=seen.length?angle(me.p,seen[0].p)+(me.hp<45?Math.PI:rnd()<.5?1.3:-1.3)+(rnd()-.5):rnd()*7
      }
    }
    const fire=s>=shot
    if(fire)shot=s+(.6+rnd()*.8)/style.rate
    const walk=s>=style.wait
    return {aim,x:walk?Math.cos(dir):0,y:walk?Math.sin(dir):0,fire,dash:!!style.dash&&me.hurt>HZ*1.9&&rnd()<.05}
  }
}
// One opening. Every number comes from the effects a player would see.
function play(name,seed){
  const w=mode==='free'?summon(create()):create(undefined,mode),act=pilot(pilots[name],random(seed*7919)),lives=[],gangs=[],burst=[]
  let born=0,hits=[],first=0,won=0
  for(let t=0;t<TICKS;t++){
    const alive=!w.heroes[0].dead
    step(w,{0:act(w,t),...bots(w)})
    for(const e of w.effects){
      if(e.kind==='hit'&&e.id===0)for(const [owner] of e.parts)hits.push({t,owner})
      if(e.kind==='burst'&&e.id===0){
        const recent=hits.filter(h=>t-h.t<=4*HZ)
        gangs.push(new Set(recent.map(h=>h.owner)).size)
        burst.push((t-recent[0].t)/HZ)
        lives.push((t-born)/HZ)
        first||=t/HZ
        hits=[]
      }
      if(e.kind==='burst'&&e.source===0)won||=t/HZ
    }
    if(!alive&&!w.heroes[0].dead)born=t
  }
  return {name,first:first||TICKS/HZ,won:won||TICKS/HZ,lives,gangs,burst,kills:w.heroes[0].kills}
}
const at=(v,q)=>+([...v].sort((a,b)=>a-b)[Math.floor(v.length*q)]??NaN).toFixed(1)
const mean=v=>+(v.reduce((a,b)=>a+b,0)/v.length).toFixed(2)
if(isMainThread){
  const jobs=Object.keys(pilots).flatMap(name=>Array.from({length:runs},(_,i)=>[name,i+1]))
  const done=(await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)})
      .once('message',resolve).once('error',reject)
  })))).flat()
  const rows={}
  for(const name of Object.keys(pilots)){
    const all=done.filter(r=>r.name===name),flat=key=>all.flatMap(r=>r[key])
    rows[name]={'1-я гибель, с':at(all.map(r=>r.first),.5),'худшие 10%, с':at(all.map(r=>r.first),.1),
      'жизнь, с':at(flat('lives'),.5),'от удара до гибели, с':at(flat('burst'),.5),'врагов на гибель':mean(flat('gangs')),
      'побед':mean(all.map(r=>r.kills)),'гибелей':mean(all.map(r=>r.lives.length)),'1-я победа, с':at(all.map(r=>r.won),.5)}
  }
  console.log(mode==='round'?'Раунд 90 с':'Свободный бой, первые 2 минуты','· прогонов на строку',runs)
  console.table(rows)
}else parentPort.postMessage(workerData.map(([name,seed])=>play(name,seed)))
