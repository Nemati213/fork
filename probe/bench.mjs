import { performance } from 'node:perf_hooks'
import { compile } from './core.mjs'
import { build } from './loadout.mjs'
const profiles=[
  ['move',{},false],
  ['move + 3',{},true],
  ['move + 9',{count:9},true]
]
const data=JSON.stringify(build())
const players=32, samples=3000
const result={runtime:process.version,platform:process.platform,players,samples,warmup:500,series:[]}
for(const [profile,settings,press] of profiles) {
  const handlers=Array.from({length:players},()=>compile(data,settings))
  const state={energy:500,active:0,cool:0}
  const keys={dx:1,dy:0,dash:false,press}
  const times=[]
  let total=0
  for(let i=0;i<samples+500;i++){
    const start=performance.now()
    for(const run of handlers) {
      const out=run(state,keys)
      total+=out.energy+out.bullets.length
    }
    const ms=performance.now()-start
    if(i>=500)times.push(ms)
  }
  times.sort((a,b)=>a-b)
  const p=q=>Number(times[Math.ceil(q*times.length)-1].toFixed(4))
  result.series.push({profile,p50_ms:p(.5),p95_ms:p(.95),p99_ms:p(.99),max_ms:p(1),total})
}
console.log(JSON.stringify(result,null,2))
