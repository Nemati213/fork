import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from './loadout.mjs'
import { compile } from './core.mjs'
const spec=build()
const trusted=JSON.stringify(spec)
const state={energy:500,active:0,cool:0}
const keys={dx:1,dy:0,dash:false,press:true}
const cast=(input={},player={},cfg={})=>compile(trusted,cfg)({...state,...player},{...keys,...input})
let checks=0
function check(name,test){test();checks++;console.log('OK',name)}
function changed(fields){return compile(JSON.stringify({...spec,...fields}))}
const playerInput={...keys,dash:true,press:false}
check('JS equals saved IR',()=>{
  assert.deepEqual(spec,JSON.parse(readFileSync(new URL('./loadout.json',import.meta.url),'utf8')))
})
if(process.argv.includes('--python'))check('Python equals JS and saved IR',()=>{
  const text=execFileSync(process.env.PYTHON || 'python',[fileURLToPath(new URL('./loadout.py',import.meta.url))],{encoding:'utf8'})
  assert.deepEqual(JSON.parse(text),spec)
})
check('default, editor, author give the same actions',()=>{
  const knobs=Object.fromEntries(Object.entries(spec.params).map(([k,a])=>[k,a[2]]))
  assert.deepEqual(cast(),cast({},{},knobs))
  assert.deepEqual(cast(),compile(trusted,{count:3})(state,keys))
  assert.deepEqual(cast().bullets.map(b=>b.offset),[-16,0,16])
})
check('all 468 combinations keep exact requested power',()=>{
  for(let total=9;total<=60;total++)for(let count=1;count<=9;count++){
    const a=cast({},{},{total,count})
    assert.equal(a.bullets.length,count)
    assert.equal(a.bullets.reduce((n,p)=>n+p.power,0),total)
    assert.equal(a.energy,500-5*total)
  }
})
check('D, dash, diagonal and atomic rejection of excess',()=>{
  assert.equal(cast().dx,1)
  const a=cast({dash:true})
  assert.equal(a.energy,120);assert.equal(a.dx,20);assert.equal(a.reason,'energy')
  assert.deepEqual(a.bullets,[]);assert.equal(a.cool,0)
  assert.equal(cast({dash:true},{energy:379}).dx,0)
  assert.equal(cast({dash:true},{energy:379}).bullets.length,3)
  const b=cast({dash:true,dy:1,press:false})
  assert(Math.abs(Math.hypot(b.dx,b.dy)-20)<1e-8)
  assert.equal(b.energy,120)
})
check('20 short writes charged as one displacement',()=>{
  const spam=changed({move:[['repeat',20,[['move',1,0]]]]})
  assert.equal(spam(state,playerInput).energy,cast({dash:true,press:false}).energy)
  assert.equal(spam(state,playerInput).dx,20)
})
check('shot cannot mint energy, ignore limits or shoot without input',()=>{
  const sideways=changed({move:[['move',0,1]]})
  assert.equal(sideways(state,{...keys,dx:0}).dy,0)
  assert.equal(sideways(state,keys).dy,1)
  assert.equal(cast({press:false}).reason,'idle')
  assert.equal(cast({},{cool:1}).reason,'cooldown')
  assert.equal(cast({},{active:22}).reason,'capacity')
  assert.equal(cast({},{active:22}).energy,500)
  assert.equal(cast({},{energy:179}).reason,'energy')
  assert.equal(cast({},{energy:180}).energy,0)
})
check('forbidden effects rejected before execution',()=>{
  for(const name of ['win','kill_all','set_hp','spawn'])assert.throws(()=>changed({move:[[name,1,1]]}),/capability/)
  assert.throws(()=>changed({fire:[['move',1,1]]}),/capability/)
  assert.throws(()=>changed({fire:[['spawn','enemy.x',1]]}),/expression/)
  assert.throws(()=>compile(trusted,{count:0}),/range/)
  assert.throws(()=>compile(trusted,{power:-1}),/unknown setting/)
  assert.throws(()=>compile(' '.repeat(4097)),/size/)
})
check('quota failures leave input intact and next module still runs',()=>{
  const prev=structuredClone(state)
  const run=fields=>changed(fields)(state,keys)
  assert.throws(()=>run({fire:[['repeat',32,[['repeat',32,[]]]]]}),/budget/)
  assert.throws(()=>run({fire:[['spawn',0,-1]]}),/spawn/)
  assert.throws(()=>run({fire:[['spawn',0,['div',10,0]]]}),/arithmetic/)
  assert.throws(()=>run({fire:[['repeat',13,[['spawn',0,1]]]]}),/batch/)
  assert.deepEqual(state,prev);assert.equal(cast().reason,'ok')
})
check('repeatable 300-step input stream, all emissions accounted for',()=>{
  const trace=()=>{
    const apply=compile(trusted,{total:37,count:6})
    let s={...state};const out=[]
    for(let i=0;i<300;i++){
      const input={dx:i%3-1,dy:(i%4===0)?1:0,dash:i%41===0,press:i%7===0}
      const next=apply(s,input)
      assert(next.energy>=0 && next.energy<=s.energy && next.active<=24)
      out.push(next)
      s={energy:Math.min(500,next.energy+10),active:Math.max(0,next.active-1),cool:next.cool}
    }
    return out
  }
  assert.deepEqual(trace(),trace())
})
console.log(checks,'groups passed,',process.version)
console.log('D + fire',JSON.stringify(cast()))
console.log('Shift+D + fire',JSON.stringify(cast({dash:true})))
