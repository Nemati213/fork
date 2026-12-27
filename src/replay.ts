import {distance} from './map.ts'
import {RETURN,type World} from './world.ts'

// The last moments before a death, shown while the hero waits for the return. A text
// tells who and how much, the picture tells how: where the shot came from and what it did.
const SPAN=72,LIVE=14,REACH=800
export class Replay{
  frames:World[]=[]
  private over=false
  private shown=0
  private time=0

  clear(){this.frames=[];this.over=false;this.shown=this.time=0}
  // Call after every step or network frame, before it can change again.
  feed(w:World){
    const me=w.heroes[0],last=this.frames.at(-1)
    if(this.over&&me.dead)return
    if(this.over||last&&w.tick<last.tick)this.clear()
    if(last&&last.tick===w.tick&&this.frames.length)last.effects.push(...w.effects)
    else{
      const near=(o:{p:World['zone']})=>distance(o.p,me.p)<REACH
      this.frames.push({...w,zone:{...w.zone},effects:[...w.effects],heroes:w.heroes.map(h=>({...h})),
        shots:w.shots.filter(near).map(s=>({...s})),queue:[...w.queue],
        crates:w.crates.filter(p=>near({p})).map(c=>({...c})),gems:w.gems.filter(p=>near({p})).map(g=>({...g}))})
      if(this.frames.length>SPAN)this.frames.shift()
    }
    this.over=!!me.dead
  }
  // What to draw instead of the empty field, slower than it was. fresh are the frames
  // reached since the last call, their effects have to be played once.
  show(w:World,fraction:number){
    const {dead,killer}=w.heroes[0],n=this.frames.length
    const past=RETURN-dead+fraction-LIVE
    if(!dead||!this.over||past<0||n<2)return
    // In a network battle dead changes with a snapshot only, so the sum may step back.
    const at=this.time=Math.max(this.time,Math.min(n-.001,past*n/(RETURN-LIVE))),i=Math.floor(at)
    const start=!this.shown,fresh=this.frames.slice(this.shown,i+1)
    this.shown=Math.max(this.shown,i+1)
    return {world:{...this.frames[i],focus:killer},fraction:at-i,fresh,start}
  }
}
