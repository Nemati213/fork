import {distance} from './map.ts'
import type {World} from './world.ts'

const names=['shot','hit','dash','pickup','burst'] as const
type Cue=typeof names[number]
const samples=new Map<Cue,AudioBuffer>()
let ctx:AudioContext|undefined,master:GainNode|undefined
// The loudest the game gets. The player's volume is a share of it.
const LOUD=.45
let enabled=true,volume=1
const level=()=>enabled?LOUD*volume:0
const last=new Map<string,number>()
const data=names.map(async name=>{
  try{
    const response=await fetch('/sfx/'+name+'.wav')
    if(response.ok)return await response.arrayBuffer()
  }catch{ /* audio is optional */ }
})

// Called only by user gestures. A blocked or muted device cannot stop gameplay.
export function unlock(){
  if(!enabled||!window.AudioContext)return
  try{
    if(!ctx){
      const ac=new AudioContext({latencyHint:'interactive'})
      ctx=ac
      master=ac.createGain()
      master.gain.value=level()
      const limiter=ac.createDynamicsCompressor()
      limiter.threshold.value=-12
      limiter.ratio.value=8
      master.connect(limiter).connect(ac.destination)
      data.forEach(async(promise,i)=>{
        const bytes=await promise
        if(bytes)try{samples.set(names[i],await ac.decodeAudioData(bytes))}catch{ /* silent fallback */ }
      })
    }
    if(ctx.state==='suspended')void ctx.resume().catch(()=>{})
  }catch{enabled=false}
}
// Called on loading too, when no device may be opened yet.
export function setSound(on:boolean,percent:number){
  enabled=on;volume=percent/100
  if(master&&ctx)master.gain.setTargetAtTime(level(),ctx.currentTime,.01)
}
// One short sound to judge a new volume by.
export function trySound(){
  unlock()
  const sample=samples.get('pickup')
  if(!ctx||!master||!enabled||!sample)return
  const voice=ctx.createBufferSource(),gain=ctx.createGain()
  voice.buffer=sample
  gain.gain.value=.7
  voice.connect(gain).connect(master)
  voice.start()
}

export function hear(w:World){
  if(!ctx||!master||!enabled||ctx.state!=='running')return
  const p=w.heroes[0].p
  for(const e of w.effects){
    const own=e.id===0||e.source===0
    const d=distance(p,e.p)
    if(!own&&d>590)continue
    let cue:Cue
    if(e.kind==='burst'||e.kind==='open'||e.kind==='blast')cue='burst'
    else if(e.kind==='shot'||e.kind==='dash')cue=e.kind
    else if(e.kind==='jump')cue='dash'
    else if((e.kind==='hit'||e.kind==='chip')&&own)cue='hit'
    else if((e.kind==='pickup'||e.kind==='repair')&&!e.id)cue='pickup'
    else continue
    const sample=samples.get(cue)
    if(!sample)continue
    const key=cue+own
    const now=ctx.currentTime
    if(now-(last.get(key)??-1)<(own ? .045:.14))continue
    last.set(key,now)
    const voice=ctx.createBufferSource(),gain=ctx.createGain(),pan=ctx.createStereoPanner()
    voice.buffer=sample
    voice.playbackRate.value=(e.kind==='open'?1.5:e.kind==='hit'&&!e.id ? .78:1)+.035*Math.sin(w.tick)
    gain.gain.value=own?(cue==='hit' ? .42:.7):.24*(1-d/590)
    pan.pan.value=Math.max(-.8,Math.min(.8,(e.p.x-p.x)/670))
    voice.connect(gain).connect(pan).connect(master)
    voice.start()
  }
}
