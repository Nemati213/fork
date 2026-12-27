import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {add,offered,print,remove,revise,swap,tunedBy} from '../src/lab-blocks.ts'
import {limits} from '../src/lab.ts'

const bare=ops=>ops.map(({line,handle,incoming,...op})=>({...op,...(op.event!=='tick'&&{handle}),...(incoming&&{incoming})}))
const same=(source,ops,note)=>assert.deepEqual(bare(compile(source).ops),bare(ops),note)
const sample=name=>samples.find(([n])=>n===name)[1]
const text=result=>{
  assert.equal(typeof result,'object',result)
  return result.source
}

test('every sample survives the way to blocks and back',()=>{
  for(const [name,source] of samples){
    const {ops}=compile(source)
    same(print(ops),ops,name)
    // The printed text is stable, so switching views does not rewrite it again.
    assert.equal(print(compile(print(ops)).ops),print(ops),name)
    assert.deepEqual(revise(source,ops),{source,whole:false})
  }
})

test('a number changes in place and keeps comments, names and sliders',()=>{
  const source=`// Моя мина
let mine
const wait = param(800, 400, 1200) // пауза
const power = 40

on.press("LMB", () => {
  mine = projectile.create({speed: 300, energy: power}) // запуск
})

on.tick(p => {
  /* ждём */
  if (p.age >= wait) {
    p.stop()
    if (p.near(105)) p.burst()
  }
})`
  const {ops}=compile(source),set=(i,change)=>ops.map((op,j)=>j===i?{...op,...change}:op)
  assert.equal(text(revise(source,set(0,{speed:450}))),source.replace('300','450'))
  assert.equal(text(revise(source,set(0,{energy:55}))),source.replace('power = 40','power = 55'))
  assert.equal(text(revise(source,set(2,{near:200}))),source.replace('105','200'))
  // One const drives two commands here. Only the changed one gets its own number.
  const split=revise(source,set(1,{after:700}))
  same(text(split),set(1,{after:700}))
  assert.equal(tunedBy(source,ops,1,'after'),undefined)
  assert.deepEqual(revise(source,ops.filter((_,i)=>i!==1)),{source:source.replace('    p.stop()\n',''),whole:false})
})

test('the slider of a block obeys the range of the author',()=>{
  const source=sample('Дробовик'),{ops}=compile(source)
  assert.deepEqual([tunedBy(source,ops,1,'count').min,tunedBy(source,ops,1,'count').max],[3,12])
  assert.equal(tunedBy(source,ops,1,'spread'),undefined)
  const next=ops.map((op,i)=>i===1?{...op,count:12}:op)
  assert.equal(text(revise(source,next)),source.replace('param(7','param(12'))
  // Outside of the range the command stops using the setting, others stay.
  same(text(revise(source,ops.map((op,i)=>i===1?{...op,count:20}:op))),ops.map((op,i)=>i===1?{...op,count:20}:op))
})

test('commands can be added, moved and removed without a rewrite of the rest',()=>{
  const note='// заметка\n',source=note+sample('Мина')
  let ops=compile(source).ops,code=source
  const apply=next=>{
    assert.equal(typeof next,'object',next)
    const result=revise(code,next)
    assert.equal(result.whole,false,print(next))
    code=text(result);same(code,next)
    assert.ok(code.startsWith(note),code)
    ops=compile(code).ops
  }
  apply(add(code,ops,'dash','press','Space'))
  apply(add(code,ops,'create','press','Space'))
  assert.match(code,/let mine, shot\n/)
  apply(add(code,ops,'split','release','Space'))
  assert.equal(ops.at(-1).handle,'shot')
  apply(add(code,ops,'turn','tick'))
  apply(add(code,ops,'create','press','LMB'))
  assert.equal(ops.at(1).handle,'shot2')
  apply(swap(ops,0,1))
  const dash=ops.findIndex(op=>op.op==='dash')
  apply(swap(ops,dash,dash+1))
  apply(remove(ops,ops.findIndex(op=>op.op==='split')))
  assert.doesNotMatch(code,/release|\n\n\n/)
  apply(remove(ops,ops.findIndex(op=>op.op==='burst')))
})

test('a removed launch takes its commands along, impossible programs are refused',()=>{
  const source=sample('Ракета и отскок'),{ops}=compile(source)
  const left=remove(ops,0)
  assert.deepEqual(left.map(op=>op.op),['dash'])
  assert.deepEqual(revise(source+' // конец',left),{source:`let rocket

on.press("Space", () => {
  self.dash("back", 140)
}) // конец`,whole:false})
  assert.match(revise(source,[]),/Добавьте/)
  assert.match(add('',left,'turn','press','LMB'),/запуск/)
  const full=Array.from({length:17},()=>ops[0])
  assert.match(revise(source,full),/16/)
  assert.match(revise(source,ops.map(op=>op.op==='create'?{...op,speed:5}:op)),/speed/)
})

test('random block edits always give exactly the asked commands',()=>{
  let seed=7
  const random=n=>((seed=Math.imul(seed,1103515245)+12345&0x7fffffff)>>>12)%n
  const events=[['press','LMB'],['hold','LMB'],['release','LMB'],['press','Space'],['release','Space'],['tick'],['tick','LMB']]
  const fields={speed:'speed',energy:'energy',rate:'rate',count:'count',spread:'spread',range:'range',after:'after',near:'radius',
    nearest:'radius',size:'size',power:'power',interval:'interval'}
  let kept=0,total=0
  for(const [name,start] of samples){
    let source=start
    for(let n=0;n<60;n++){
      const {ops}=compile(source),i=random(ops.length),what=random(4)
      let next
      if(what===0){
        const [event,key]=events[random(events.length)],kinds=offered(event)
        next=add(source,ops,kinds[random(kinds.length)],event,key)
      }else if(what===1)next=remove(ops,i)
      else if(what===2){
        const j=ops.findIndex((op,j)=>j>i&&op.event===ops[i].event&&op.key===ops[i].key)
        if(j<0)continue
        next=swap(ops,i,j)
      }else{
        const own=Object.keys(fields).filter(k=>ops[i][k]!==undefined)
        if(!own.length)continue
        const key=own[random(own.length)],[min,max]=limits[fields[key]]
        next=ops.map((op,j)=>j===i?{...op,[key]:min+random(max-min+1)}:op)
      }
      if(typeof next==='string')continue
      const result=revise(source,next)
      if(typeof result==='string')continue
      same(result.source,next,name+' · '+n)
      total++;if(!result.whole)kept++
      source=result.source
    }
  }
  assert.ok(total>400,String(total))
  assert.ok(kept/total>.9,kept+' из '+total)
})
