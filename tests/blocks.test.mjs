import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {add,edited,offered,print,remove,revise,tunedBy} from '../src/lab-blocks.ts'
import {limits} from '../src/lab.ts'

const bare=ops=>JSON.parse(JSON.stringify(ops.map(({line,handle,incoming,...op})=>({...op,...(op.event!=='tick'&&op.event!=='hit'&&{handle}),...(incoming&&{incoming})}))))
const same=(source,ops,note=source)=>assert.deepEqual(bare(compile(source).ops),bare(ops),note)
const sample=name=>samples.find(([n])=>n===name)[1]
// Edit the text, check that it gives exactly the wanted commands and nothing was lost.
function change(source,edit){
  assert.equal(typeof edit,'object',edit)
  const result=revise(source,edit)
  assert.equal(typeof result,'object',result)
  same(result.source,edited(compile(source).ops,edit),result.source)
  assert.equal(result.lost,false,result.source)
  return result.source
}
const set=(source,i,fields)=>change(source,{set:i,op:{...compile(source).ops[i],...fields}})

test('every sample survives the way to blocks and back',()=>{
  for(const [name,source] of samples){
    const {ops}=compile(source)
    same(print(ops),ops,name)
    // The printed text is stable, so switching views does not rewrite it again.
    assert.equal(print(compile(print(ops)).ops),print(ops),name)
    assert.deepEqual(revise(source,{set:0,op:ops[0]}),{source,lost:false})
  }
})

const mine=`// Моя мина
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

test('a number changes in place and keeps comments, names and sliders',()=>{
  assert.equal(set(mine,0,{speed:450}),mine.replace('300','450'))
  assert.equal(set(mine,0,{energy:55}),mine.replace('power = 40','power = 55'))
  assert.equal(set(mine,2,{near:200}),mine.replace('105','200'))
  assert.equal(change(mine,{cut:[1]}),mine.replace('    p.stop()\n',''))
  // Options named like variables, and the short form of an option.
  const short=`let shot
const speed = param(300, 100, 500), energy = 40
on.press("LMB", () => { shot = projectile.create({speed, energy}) })`
  assert.equal(set(short,0,{speed:320}),short.replace('param(300','param(320'))
  assert.equal(set(short,0,{speed:700}),short.replace('{speed,','{speed: 700,'))
})

test('a launch angle appears, changes and keeps its setting',()=>{
  const source=sample('Дробовик'),turned=set(source,0,{angle:-45})
  assert.match(turned,/energy: 35, angle: -45\n/)
  assert.equal(set(turned,0,{angle:30}),turned.replace('-45','30'))
  const tuned=turned.replace('-45','-a').replace('let shot','let shot\nconst a = param(20, -90, 90)')
  assert.equal(compile(tuned).ops[0].angle,-20)
  assert.match(set(tuned,0,{angle:10}),/angle: 10/)
  const direct=tuned.replace('-a','a')
  assert.deepEqual(tunedBy(direct,0,compile(direct).ops[0],'angle'),[-90,90])
  assert.match(set(direct,0,{angle:-60}),/param\(-60, -90, 90\)/)
  assert.throws(()=>compile(direct.replace('-90, 90','-190, 90')),/a = -190/)
})

test('bounces join a launch that has none, a push is added with a name',()=>{
  const source=sample('Клещи'),{ops}=compile(source)
  assert.match(set(source,1,{bounces:2}),/angle: 70, bounces: 2 \}/)
  assert.match(change(source,add(source,ops,'push','tick')),/p\.push\(150, -150\)/)
  // At the size limit a longer number is refused, the settings of the text stay.
  const full=sample('Рикошет').padEnd(8192),first=compile(full).ops
  assert.match(revise(full,{set:0,op:{...first[0],energy:100}}),/8192/)
})

test('the slider of a block obeys the range of the author',()=>{
  const source=sample('Дробовик'),{ops}=compile(source)
  assert.deepEqual(tunedBy(source,1,ops[1],'count'),[3,12])
  assert.equal(tunedBy(source,1,ops[1],'spread'),undefined)
  assert.equal(set(source,1,{count:12}),source.replace('param(7','param(12'))
  // One setting behind two commands stays with the other one.
  const both=mine.replace('p.stop()','p.stop()\n  }\n  if (p.age >= wait) {'),twice=compile(both).ops
  assert.equal(tunedBy(both,1,twice[1],'after'),undefined)
  assert.equal(set(both,1,{after:700}),both.replace('>= wait','>= 700'))
})

test('a new target or condition leaves the rest of the command alone',()=>{
  const source=`let rocket
const rate = param(180, 120, 240), wait = param(500, 100, 900)

on.press("LMB", () => {
  rocket = projectile.create({speed: 300, energy: 40})
})

on.tick(p => {
  p.turnToward(/* цель */ self, rate) // поворот
  if (p.age >= wait) p.burst()
})`
  const aimed=set(source,1,{home:undefined,nearest:200,incoming:false})
  assert.equal(aimed,source.replace('self','p.nearest(200)'))
  assert.equal(set(aimed,1,{incoming:true}),source.replace('self','p.incoming(200)'))
  assert.equal(set(source,1,{near:90}),source.replace('p.turn','if (p.near(90)) p.turn'))
  const both=set(source,2,{near:90})
  assert.match(both,/ {2}if \(p\.age >= wait\) \{\n {4}if \(p\.near\(90\)\) p\.burst\(\)\n {2}\}/)
  assert.match(set(both,2,{after:undefined}),/\n {2}if \(p\.near\(90\)\) p\.burst\(\)\n/)
  assert.match(set(both,2,{near:undefined}),/\n {2}if \(p\.age >= wait\) p\.burst\(\)\n/)
})

test('a command moves to another projectile together with its sensor',()=>{
  const source=`let a, b
on.press("LMB", () => {
  a = projectile.create({speed: 300, energy: 20})
  b = projectile.create({speed: 300, energy: 20, angle: 20})
})
on.hold("LMB", () => { a.turnToward(a.nearest(200), 180) })`
  assert.equal(set(source,2,{handle:'b'}),source.replace('a.turnToward(a.nearest','b.turnToward(b.nearest'))
  assert.match(set(source,2,{handle:'b',nearest:undefined,incoming:undefined}),/b\.turnToward\(input\.cursor, 180\)/)
})

test('equal neighbours are told apart',()=>{
  const source=sample('Управляемая ракета').replace('  rocket.turnToward(input.cursor, 180)','  rocket.turnToward(input.cursor, 180)\n  rocket.turnToward(input.cursor, r)')
    .replace('let rocket','let rocket\nconst r = param(180, 120, 240)')
  assert.equal(change(source,{cut:[1]}),source.replace('  rocket.turnToward(input.cursor, 180)\n',''))
  assert.equal(change(source,{cut:[2]}),source.replace('  rocket.turnToward(input.cursor, r)\n',''))
})

test('commands can be added, moved and removed without a rewrite of the rest',()=>{
  let code='// заметка\n'+sample('Мина'),ops=compile(code).ops
  const apply=edit=>{code=change(code,edit);ops=compile(code).ops;assert.match(code,/^\/\/ заметка\n/)}
  const put=(...where)=>apply(add(code,ops,...where))
  put('dash','press','Space')
  put('create','press','Space')
  assert.match(code,/let mine, shot\n/)
  put('split','release','Space')
  assert.equal(ops.at(-1).handle,'shot')
  put('turn','tick')
  put('create','press','LMB')
  assert.equal(ops.at(1).handle,'shot2')
  apply({swap:[0,1]})
  const dash=ops.findIndex(op=>op.op==='dash')
  apply({swap:[dash,dash+1]})
  apply(remove(ops,ops.findIndex(op=>op.op==='split')))
  assert.doesNotMatch(code,/release|\n\n\n/)
  apply(remove(ops,ops.findIndex(op=>op.op==='burst')))
  // Handlers without braces, several commands on a line and a comment behind them.
  const dense=`let a; on.press("LMB", () => { a = projectile.create({speed: 100, energy: 50}); a.stop() }) // раз
on.release("LMB", () => a.burst())
on.tick(p => p.turnToward(self, 90)) // два`
  const first=compile(dense).ops
  assert.match(change(dense,{swap:[0,1]}),/\{ a\.stop\(\); a = projectile/)
  assert.match(change(dense,add(dense,first,'split','release','LMB')),/\{\n {2}a\.burst\(\)\n {2}a\.split\(6, 60\)\n\}/)
  assert.match(change(dense,add(dense,first,'shoot','tick')),/\/\/ два$/)
  assert.match(set(dense,3,{near:50}),/if \(p\.near\(50\)\) p\.turnToward\(self, 90\)/)
})

test('a removed launch takes its commands along, impossible programs are refused',()=>{
  const source=sample('Ракета и отскок')+' // конец',{ops}=compile(source)
  assert.equal(change(source,remove(ops,0)),`let rocket

on.press("Space", () => {
  self.dash("back", 140)
}) // конец`)
  assert.match(revise(source,{cut:ops.map((_,i)=>i)}),/Добавьте/)
  assert.match(add('',[],'turn','press','LMB'),/запуск/)
  assert.match(revise(source,{set:0,op:{...ops[0],speed:5}}),/speed/)
  let full=source
  for(let n=ops.length;n<16;n++)full=change(full,{add:{...ops[3]}})
  assert.match(revise(full,{add:ops[3]}),/16/)
})

test('a program that has to be printed anew says what it loses',()=>{
  // Two commands share one if, so the second time has no place in the text.
  const {ops}=compile(mine),result=revise(mine,{set:1,op:{...ops[1],after:undefined}})
  same(result.source,edited(ops,{set:1,op:{...ops[1],after:undefined}}))
  assert.equal(result.lost,true)
  assert.equal(revise(sample('Дрон-стрелок'),{set:1,op:{...compile(sample('Дрон-стрелок')).ops[1],after:undefined}}).lost,false)
})

test('the largest programs are edited without a pause',()=>{
  const source=('const '+[...Array.from({length:6},(_,i)=>`p${i}=param(100,80,150)`),...Array.from({length:850},(_,i)=>`a${i}=100`)].join(',')+
    ';on.press("LMB",()=>{'+'self.dash("aim",100);'.repeat(16)+'})').padEnd(8192)
  const start=performance.now(),{ops}=compile(source),once=performance.now()-start
  same(revise(source,{set:15,op:{...ops[15],range:101}}).source,edited(ops,{set:15,op:{...ops[15],range:101}}))
  // A few compilations and not one per number in the text.
  assert.ok(performance.now()-start<once*12+200)
})

test('hit cards use the local parameter and start without conditions',()=>{
  const source=sample('Заморозка').replace('p =>','ball =>').replace('p.slow','ball.slow')
  const {ops}=compile(source)
  assert.deepEqual(offered('hit'),['slow','poison','drain','split','burst'])
  for(const kind of offered('hit')){
    const edit=add(source,ops,kind,'hit','LMB')
    assert.equal(edit.add.after,undefined)
    assert.equal(edit.add.near,undefined)
    assert.ok(change(source,edit).includes('ball.'+kind+'('))
  }
  const timed=set(source,1,{after:500,percent:40,time:1000})
  assert.ok(timed.includes('if (ball.age >= 500) ball.slow(40, 1000)'))
  assert.equal(set(timed,1,{after:undefined,percent:50,time:1500}),source)
})

test('hit edits keep sliders and survive removal of a launch with the same name',()=>{
  const source=sample('Ядовитый шип')
  assert.deepEqual(tunedBy(source,2,compile(source).ops[2],'amount'),[8,30])
  assert.ok(set(source,2,{amount:19}).includes('param(19, 8, 30)'))
  const ice=sample('Заморозка').replaceAll('ice','p')
  assert.ok(change(ice,remove(compile(ice).ops,0)).includes('p.slow(50, 1500)'))
})

test('charge and launch cards respect their events and preserve the author’s slider',()=>{
  const source=sample('Заряженный выстрел')
  for(const event of ['press','hold','release','tick','hit']){
    assert.equal(offered(event).includes('charge'),event==='hold')
    assert.equal(offered(event).includes('launch'),['press','hold','release'].includes(event))
  }
  assert.deepEqual(tunedBy(source,2,compile(source).ops[2],'rate'),[5,80])
  assert.equal(set(source,2,{rate:72}),source.replace('param(60','param(72'))
  assert.equal(set(source,3,{speed:900}),source.replace('launch(800)','launch(900)'))
})

test('random block edits always give exactly the asked commands',()=>{
  let seed=7
  const random=n=>((seed=Math.imul(seed,1103515245)+12345&0x7fffffff)>>>12)%n
  const events=[['press','LMB'],['hold','LMB'],['release','LMB'],['press','Space'],['hold','Space'],['release','Space'],['tick'],['tick','LMB'],['hit'],['hit','LMB'],['hit','Space']]
  const changed=new Set()
  const fields={speed:'speed',energy:'energy',rate:'rate',count:'count',spread:'spread',range:'range',after:'after',near:'radius',
    nearest:'radius',size:'size',power:'power',interval:'interval',angle:'angle',bounces:'bounces',reach:'reach',force:'force',
    percent:'percent',time:'time',amount:'amount'}
  let kept=0,total=0
  for(const [name,start] of samples){
    let source='// метка\n'+start
    for(let n=0;n<60;n++){
      const {ops}=compile(source),i=random(ops.length),what=random(6),op=ops[i]
      let edit
      if(what===0){
        const [event,key]=events[random(events.length)],kinds=offered(event)
        edit=add(source,ops,kinds[random(kinds.length)],event,key)
      }else if(what===1)edit=remove(ops,i)
      else if(what===2){
        const j=ops.findIndex((o,j)=>j>i&&o.event===op.event&&o.key===op.key)
        if(j<0)continue
        edit={swap:[i,j]}
      }else if(what===3&&op.event==='tick')edit={set:i,op:{...op,after:random(2)?op.after??600:undefined,near:random(2)?op.near??100:undefined}}
      else if(what===3&&op.event==='hit')edit={set:i,op:{...op,after:op.after===undefined?600:undefined}}
      else if(what===4&&op.op==='turn'){
        const to=random(4)
        edit={set:i,op:{...op,home:to===0||undefined,nearest:to>1?op.nearest??200:undefined,incoming:to>1?to===2:undefined}}
      }else{
        const own=Object.keys(fields).filter(k=>op[k]!==undefined)
        if(!own.length)continue
        const key=own[random(own.length)],[min,max]=limits[op.op==='charge'?'charge':fields[key]]
        edit={set:i,op:{...op,[key]:min+random(max-min+1)}}
      }
      if(typeof edit==='string')continue
      const result=revise(source,edit)
      if(typeof result==='string')continue
      same(result.source,edited(ops,edit),name+' · '+n)
      if('set' in edit)changed.add(op.op)
      total++
      if(result.source.startsWith('// метка'))kept++
      else source='// метка\n'+result.source
      if(!result.lost)source=result.source
    }
  }
  assert.ok(total>400,String(total))
  assert.ok(changed.has('charge')&&changed.has('launch'))
  assert.ok(kept/total>.9,kept+' из '+total)
})
