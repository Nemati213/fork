// What does a rung of the ladder ask for? Every sample of the Lab climbs every rung in the
// hands of the pilot of the bots, and the player hesitates a little longer at every start.
// The limits of the stars and the advice after a defeat in src/ladder.ts come from here.
// About a minute on half of the cores:
//   node probe/stars.mjs [starts] [threads]
import {availableParallelism} from 'node:os'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {compile,kind,samples} from '../src/lab-compiler.ts'
import {easeOf,rungs} from '../src/ladder.ts'
import {bots,createDuel,ended,step} from '../src/world.ts'
import {HZ} from '../src/abilities.ts'

const starts=Number(process.argv[2]??8),threads=Number(process.argv[3]??Math.ceil(availableParallelism()/2))
const mine=samples.map(([name,source])=>({name,program:compile(source)}))
const foes=rungs.map(({name,source})=>({name,program:compile(source??samples.find(([n])=>n===name)[1])}))

function climb([i,j]){
  const won=[]
  for(let s=0;s<starts;s++){
    const w=createDuel(mine[j].program,foes[i],easeOf(i))
    // The pilot plays a program only for a hero with a name.
    w.rivals[0]='Вы'
    while(!ended(w)){
      const inputs=bots(w,true)
      if(w.tick<s*11)delete inputs[0]
      step(w,inputs)
    }
    const [me,foe]=w.heroes
    won.push({win:me.kills>foe.kills,clean:!foe.kills,time:w.tick/HZ})
  }
  return [i,j,won]
}

if(isMainThread){
  const jobs=rungs.flatMap((_,i)=>mine.map((_,j)=>[i,j]))
  const rows=(await Promise.all(Array.from({length:threads},(_,n)=>new Promise((resolve,reject)=>{
    new Worker(new URL(import.meta.url),{argv:process.argv.slice(2),workerData:jobs.filter((_,i)=>i%threads===n)})
      .once('message',resolve).once('error',reject)
  })))).flat()
  for(const [i,{name,ops,time,tips}] of rungs.entries()){
    const own=rows.filter(r=>r[0]===i).map(([,j,won])=>({...mine[j],ops:mine[j].program.ops.length,won}))
    const wins=own.flatMap(({won,ops})=>won.filter(d=>d.win).map(d=>({...d,ops})))
    const times=wins.map(d=>d.time).sort((a,b)=>a-b),at=q=>times[Math.floor(q*(times.length-1))]?.toFixed(0)
    const short=n=>own.filter(p=>p.ops<=n&&p.won.some(d=>d.win)).length
    console.log('\n'+(i+1)+'. '+name+' ('+kind(foes[i].program)+'): побед '+Math.round(100*wins.length/(own.length*starts))+'%, без гибели '+
      Math.round(100*wins.filter(d=>d.clean).length/wins.length)+'% из них')
    console.log('   секунды: быстрейшая '+at(0)+', четверть '+at(.25)+', половина '+at(.5)+', три четверти '+at(.75))
    console.log('   побеждали программы до 1, 2, 3, 4 команд: '+[1,2,3,4].map(short).join(', '))
    const taken=test=>own.filter(p=>p.won.some(d=>d.win&&test(d,p))).length
    console.log('   звезду берут программ: без гибели '+taken(d=>d.clean)+', до '+ops+' команд '+taken((_,p)=>p.ops<=ops)+', до '+time+' с '+taken(d=>d.time<=time)+
      ', все три сразу '+taken((d,p)=>d.clean&&p.ops<=ops&&d.time<=time))
    const share=p=>p.won.filter(d=>d.win).length/starts
    console.log('   от 75%: '+own.sort((a,b)=>share(b)-share(a)).filter(p=>share(p)>=.75).map(p=>p.name+' '+Math.round(100*share(p))+'% ('+kind(p.program)+', '+p.ops+')').join(' · '))
    console.log('   советы: '+tips.map(([n])=>n+' '+Math.round(100*share(own.find(p=>p.name===n)))+'%').join(' · '))
  }
}else parentPort.postMessage(workerData.map(climb))
