import type {World} from './world.ts'

// Facts of one sitting for whoever watches a playtest: when the player fired, won,
// died, changed the ability and came back for more. Lives in memory until the page
// reloads and is never sent anywhere.
const clock=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
export class Journal{
  lines:{at:number,what:string}[]=[]
  counts=new Map<string,number>()
  places=new Map<string,number>()
  // at — seconds since the page was opened.
  note(what:string,at:number){
    const n=(this.counts.get(what)??0)+1
    this.counts.set(what,n)
    // A long evening must not grow the list without end, the counters go on.
    if(this.lines.length<80)this.lines.push({at,what:n>1?what+' ('+n+')':what})
  }
  first(what:string,at:number){if(!this.counts.has(what))this.note(what,at)}
  spend(place:string,seconds:number){this.places.set(place,(this.places.get(place)??0)+seconds)}
  feed(w:World,at:number){
    for(const e of w.effects){
      if(e.kind==='shot'&&e.id===0)this.first('Первый выстрел',at)
      if(e.kind==='hit'&&e.id&&e.parts?.some(([owner])=>owner===0))this.first('Первое попадание',at)
      if(e.kind!=='burst')continue
      // Only the boss is shared. He is not a victory over a rival.
      if(e.parts){if(e.parts.some(([id])=>id===0))this.note('Босс',at)}
      else if(e.id===0)this.tally('Гибели','Первая гибель',at)
      else if(e.source===0)this.tally('Победы','Первая победа',at)
    }
  }
  tally(total:string,first:string,at:number){
    this.first(first,at)
    this.counts.set(total,(this.counts.get(total)??0)+1)
  }
  report(){
    const count=(what:string)=>this.counts.get(what)??0
    return [...this.lines.map(l=>clock(l.at)+'  '+l.what),'',
      'Побед '+count('Победы')+', гибелей '+count('Гибели'),
      'Время: '+([...this.places].filter(([,s])=>s>=1).map(([place,s])=>place+' '+clock(s)).join(', ')||'меньше секунды')].join('\n')
  }
}
