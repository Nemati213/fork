import {HZ} from './abilities.ts'
import {along} from './map.ts'
import {bots,create,labState,step,type Rival} from './world.ts'
import type {Program} from './lab.ts'

// Two programs, both played by the pilot of the bots. A timeout with equal health or
// a double kill is half a point each. probe/answers.mjs measures the table of answers here.
export function duel(a:Rival,b:Rival,i:number){
  // The round keeps both pilots near the centre, with no crates or learning handicap.
  const w=create(undefined,'round')
  w.heroes.length=2
  w.gems=[]
  w.tick=i*71%(82*HZ)
  w.rivals={0:a.name,1:b.name}
  w.codes={0:labState(a.program),1:labState(b.program)}
  const r=65+i*73%175,angle=(i%5-2)*.24
  for(const h of w.heroes)h.p=along({x:0,y:0},angle,h.id?r:-r)
  const [left,right]=w.heroes
  for(let t=0;t<8*HZ&&!left.dead&&!right.dead;t++)step(w,bots(w,true))
  return {points:(1+Math.sign(left.hp-right.hp))/2,dealt:100-right.hp,taken:100-left.hp}
}

// Every rival is met from the same starts on both sides, so equal programs get equal
// numbers and a difference between two checks comes from the edit alone. With four
// times more starts the total of no bundled program moves by more than 3 percent.
export const STARTS=24
export type Row={name:string,met:number,points:number,dealt:number,taken:number}
export class Sparring{
  readonly program:Program
  readonly rivals:Rival[]
  readonly rows:Row[]
  readonly total:number
  done=0
  constructor(program:Program,rivals:Rival[],starts=STARTS){
    this.program=program
    this.rivals=rivals
    this.rows=rivals.map(({name})=>({name,met:0,points:0,dealt:0,taken:0}))
    this.total=rivals.length*starts*2
  }
  get finished(){return this.done===this.total}
  // One duel takes a few milliseconds, so the caller decides how many fit in a frame.
  next(){
    if(this.finished)return
    // Rivals take turns, and the unfinished rows grow together.
    const n=this.rivals.length,j=this.done%n,round=Math.floor(this.done/n),row=this.rows[j]
    // The pilot plays a program only for a hero with a name.
    const me={name:'Вы',program:this.program},rival=this.rivals[j]
    if(round%2){
      const {points,dealt,taken}=duel(rival,me,round>>1)
      row.points+=1-points;row.dealt+=taken;row.taken+=dealt
    }else{
      const {points,dealt,taken}=duel(me,rival,round>>1)
      row.points+=points;row.dealt+=dealt;row.taken+=taken
    }
    row.met++
    this.done++
  }
  get sum():Row{
    const add=(key:'met'|'points'|'dealt'|'taken')=>this.rows.reduce((n,r)=>n+r[key],0)
    return {name:'Всего',met:add('met'),points:add('points'),dealt:add('dealt'),taken:add('taken')}
  }
}
// Percent of points and the average damage of one duel.
export function share({met,points,dealt,taken}:Row){
  const of=(n:number)=>met?Math.round(n/met):0
  return {wins:of(100*points),dealt:of(dealt),taken:of(taken)}
}
// Comments and blank lines move the commands, but the program stays the same.
export const alike=(a:Program,b:Program)=>{
  const plain=({ops}:Program)=>JSON.stringify(ops.map(op=>({...op,line:0})))
  return plain(a)===plain(b)
}
