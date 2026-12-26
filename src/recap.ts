import {HZ} from './abilities.ts'
import type {World} from './world.ts'

// Explains a death: who hit the player in the last seconds, with what and how hard.
const WINDOW=HZ*4
export class Recap{
  hits:{tick:number,owner:number,weapon:string,amount:number}[]=[]
  text=''
  clear(){this.hits=[];this.text=''}
  feed(w:World,name:(id:number)=>string,weapon:(id:number)=>string){
    for(const e of w.effects){
      if(e.id)continue
      // Remember the weapon at the moment of the hit, its owner may change it later.
      if(e.kind==='hit')for(const [owner,amount] of e.parts??[])this.hits.push({tick:w.tick,owner,weapon:weapon(owner),amount})
      if(e.kind==='burst')this.text=this.explain(w.tick,name)
    }
    if(!w.heroes[0].dead)this.text=''
    this.hits=this.text?[]:this.hits.filter(h=>h.tick<=w.tick&&w.tick-h.tick<=WINDOW)
  }
  explain(tick:number,name:(id:number)=>string){
    const recent=this.hits.filter(h=>h.tick<=tick&&tick-h.tick<=WINDOW),sums=new Map<string,{who:string,amount:number,count:number}>()
    for(const h of recent){
      const who=name(h.owner)+' · '+h.weapon,row=sums.get(who)??{who,amount:0,count:0}
      row.amount+=h.amount;row.count++
      sums.set(who,row)
    }
    if(!sums.size)return ''
    const seconds=((tick-recent[0].tick)/HZ).toFixed(1).replace('.',',')
    const rows=[...sums.values()].sort((a,b)=>b.amount-a.amount)
    const list=rows.slice(0,3).map(r=>r.who+' −'+r.amount).join(', ')+(rows.length>3?' и другие':'')
    return tick-recent[0].tick<HZ/6?'Одним залпом: '+list:'За '+seconds+' с: '+list
  }
}
