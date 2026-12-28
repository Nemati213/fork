import test from 'node:test'
import assert from 'node:assert/strict'
import {idle} from '../src/abilities.ts'
import {readProgram,VERSION} from '../src/lab.ts'
import {create,labState,step} from '../src/world.ts'

// The same fight with other hero numbers must end in the same way. Heroes stand close
// together, because rounds that start inside two bodies or fields used to favor the smaller number.
let seed=0
const rnd=()=>{
  seed=(seed+0x6D2B79F5)>>>0
  let t=Math.imul(seed^seed>>>15,seed|1)
  t^=t+Math.imul(t^t>>>7,t|61)
  return ((t^t>>>14)>>>0)/4294967296
}
const int=(a,b)=>a+Math.floor(rnd()*(b-a+1)),pick=list=>list[int(0,list.length-1)]
function program(){
  const ops=[],add=op=>ops.push({line:ops.length+1,handle:'a',...op})
  add({event:'press',key:'LMB',op:'create',speed:pick([80,300,600,900]),energy:int(20,60),bounces:int(0,2)})
  if(rnd()<.3)add({event:'press',key:'LMB',op:'field',size:int(16,110),mode:pick(['absorb','reflect'])})
  if(rnd()<.6)add({event:'tick',...pick([{op:'turn',rate:int(60,720),nearest:int(100,320)},{op:'push',reach:int(60,220),force:pick([-200,200])},
    {op:'shoot',power:int(1,8),interval:int(150,900)},{op:'burst',near:int(30,150)}])})
  if(rnd()<.5){
    add({event:'hold',key:'LMB',op:'charge',rate:int(5,80)})
    add({event:'release',key:'LMB',op:'launch',speed:int(80,900)})
  }
  for(let i=int(1,3);i;i--)add({event:'hit',...pick([{op:'slow',percent:int(10,60),time:int(200,2000)},{op:'poison',amount:int(1,20)},
    {op:'drain',amount:int(1,20)},{op:'split',count:int(2,9),spread:int(0,360)},{op:'burst'}])})
  const result=readProgram({version:VERSION,ops})
  assert.equal(typeof result,'object',String(result))
  return result
}

test('hero numbers change nothing in a crowded fight of programs',()=>{
  let hits=0
  for(let round=0;round<150;round++){
    seed=round*7919
    const n=int(2,5),ids=[...Array(n).keys()],mixed=ids.map(i=>i)
    for(let i=n-1;i;i--){const j=int(0,i);[mixed[i],mixed[j]]=[mixed[j],mixed[i]]}
    const programs=ids.map(program),start=ids.map(i=>({x:-100+i*50+rnd()*20,y:20+rnd()*50,hp:int(20,100),energy:int(40,100)}))
    const worlds=[ids,mixed].map(map=>{
      const w={...create(undefined,'free',13),codes:{}}
      w.crates=[];w.gems=[];w.heroes=w.heroes.slice(0,n)
      for(const i of ids){
        const h=w.heroes.find(h=>h.id===map[i]),{x,y,hp,energy}=start[i]
        Object.assign(h,{p:{x,y},prev:{x,y},hp,energy,shield:0})
        w.codes[h.id]=labState(structuredClone(programs[i]))
      }
      return {w,map,hero:i=>w.heroes.find(h=>h.id===map[i])}
    })
    const tidy=v=>Math.round(v*1e5)/1e5
    // Equal shares in one kill still go to the smaller number, so kills are left out.
    const state=({w,map,hero})=>ids.map(i=>{
      const {p,hp,energy,dead,slow,poison,id}=hero(i)
      return {p:[tidy(p.x),tidy(p.y)],hp,energy,dead,slow,poison:(poison??[]).map(([from,left])=>map.indexOf(from)+':'+left).sort(),
        shots:w.shots.filter(s=>s.owner===id).map(s=>[tidy(s.p.x),tidy(s.p.y),s.power,s.life].join()).sort()}
    })
    for(let t=0;t<120;t++){
      const acts=ids.map(i=>({x:int(-1,1),y:int(-1,1),fire:rnd()<.4,at:(i+int(1,n-1))%n}))
      for(const {w,map,hero} of worlds){
        const inputs=Object.fromEntries(ids.map(i=>{
          const {at,...act}=acts[i],{p}=hero(i),cursor={...hero(at).p}
          return [map[i],{...idle,...act,aim:Math.atan2(cursor.y-p.y,cursor.x-p.x),cursor}]
        }))
        step(w,inputs)
      }
      const [a,b]=worlds.map(state)
      assert.deepEqual(b,a,'fight '+round+', step '+t+', numbers '+mixed)
      hits+=worlds[0].w.effects.filter(e=>e.kind==='hit').length
      // A hero returns to a place chosen by number.
      if(worlds[0].w.heroes.some(h=>h.dead===1))break
    }
  }
  assert.ok(hits>1000,String(hits))
})
