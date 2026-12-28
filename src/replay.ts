import {distance} from './map.ts'
import {RETURN,type World} from './world.ts'

// The last moments before a death, shown while the hero waits for the return. A text
// tells who and how much, the picture tells how: where the shot came from and what it did.
// SPAN, LIVE and LATE are steps of the battle, however many frames a second are drawn.
// The last REST steps before the return hold the final moment, so it can be seen.
const SPAN=71,LIVE=14,REST=10,LATE=12,GAP=30,REACH=800
export class Replay{
  frames:World[]=[]
  private over=false
  private shown=0
  private time=0
  private fell=0
  private at=0
  private left=0

  clear(){this.frames=[];this.over=false;this.shown=this.time=this.fell=this.at=this.left=0}
  // Call after every step or network frame, before it can change again.
  feed(w:World){
    const me=w.heroes[0]
    // Another battle or a visit to the Lab in between. The hero may be dead again by now.
    // Over the network the short life between two deaths can fall between two frames.
    if(this.at&&(w.tick<this.at||w.tick-this.at>GAP)||this.left&&me.dead>this.left)this.clear()
    if(this.over&&!me.dead)this.clear()
    this.at=w.tick
    this.left=me.dead
    if(this.over)return
    const last=this.frames.at(-1)
    // Over the network the own death is known at once and the shot that caused it comes a few
    // steps later with all the others. Until then the hero of the last living frame stands in.
    const burst=w.effects.some(e=>e.kind==='burst'&&e.id===0)
    if(me.dead&&!burst){
      this.fell||=w.tick
      if(!last||w.tick-this.fell>LATE){this.over=true;return}
    }
    if(last?.tick===w.tick){
      // A stalled connection stops the clock but not the own sparks.
      if(last.effects.length<200)last.effects.push(...w.effects)
    }else{
      const near=(o:{p:World['zone']})=>distance(o.p,me.p)<REACH
      this.frames.push({...w,zone:{...w.zone},effects:[...w.effects],heroes:w.heroes.map((h,i)=>({...(!i&&me.dead&&!burst?last!.heroes[0]:h)})),
        shots:w.shots.filter(near).map(s=>({...s})),queue:[...w.queue],
        crates:w.crates.filter(p=>near({p})).map(c=>({...c})),gems:w.gems.filter(p=>near({p})).map(g=>({...g}))})
      while(w.tick-this.frames[0].tick>SPAN)this.frames.shift()
    }
    this.over=!!me.dead&&burst
  }
  // What to draw instead of the empty field, slower than it was. fresh are the frames
  // reached since the last call, their effects have to be played once.
  show(w:World,fraction:number){
    const {dead,killer}=w.heroes[0],{frames}=this
    const past=RETURN-dead+fraction-LIVE
    if(!dead||!this.over||past<0||frames.length<2)return
    const first=frames[0].tick,span=frames.at(-1)!.tick-first+1
    // In a network battle dead changes with a snapshot only, so the sum may step back.
    const at=this.time=Math.max(this.time,first+Math.min(span-.001,past*span/(RETURN-LIVE-REST)))
    let i=Math.max(0,this.shown-1)
    while(frames[i+1]?.tick<=at)i++
    const {tick}=frames[i]
    const start=!this.shown,fresh=frames.slice(this.shown,i+1)
    this.shown=Math.max(this.shown,i+1)
    return {world:{...frames[i],focus:killer},fraction:(at-tick)/((frames[i+1]?.tick??tick+1)-tick),fresh,start}
  }
}
