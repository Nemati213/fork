import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,LabError,samples} from '../src/lab-compiler.ts'
import {add,edited,offered,print,remove,revise,written} from '../src/lab-blocks.ts'
import {actionCost,dashPreview,JUMP_WAIT,live,readProgram,VERSION} from '../src/lab.ts'
import {bots,createBattle,createLab,step} from '../src/world.ts'
import {idle} from '../src/abilities.ts'

const sample=name=>samples.find(([n])=>n===name)[1]
const range=source=>createLab(compile(source))
const act=(w,input={},steps=1)=>{for(let i=0;i<steps;i++)step(w,{0:{...idle,...input}})}
const tap=(w,key,input={})=>{act(w,{...input,[key]:true});act(w,input)}
const kinds=w=>w.effects.map(e=>e.kind)

test('the second press sets off the mine and the third one lays a new one',()=>{
  const w=range(sample('Мина по кнопке')),me=w.heroes[0]
  tap(w,'dash')
  assert.deepEqual(w.shots.map(s=>[s.handle,s.speed]),[['mine',0]])
  const {energy}=me
  act(w,{dash:true})
  // Only the first branch has run: no energy is taken and nothing is created.
  assert.ok(me.energy>=energy)
  assert.deepEqual(w.shots.map(s=>[s.handle,s.blast]),[[undefined,true]])
  act(w)
  // The round waits for its fuse and no longer answers to the name.
  act(w,{dash:true})
  assert.deepEqual(w.shots.map(s=>s.handle),[undefined,'mine'])
  let blasts=0
  for(let i=0;i<20;i++){act(w);blasts+=kinds(w).filter(k=>k==='blast').length}
  assert.equal(blasts,1)
})

test('a mark brings the hero back, the preview follows the field',()=>{
  const w=range(sample('Метка возврата')),me=w.heroes[0],{program}=w.lab,start={...me.p}
  assert.equal(dashPreview(program,me.p,idle,w.shots),undefined)
  tap(w,'dash')
  act(w,{x:1},JUMP_WAIT+5)
  const preview=dashPreview(program,me.p,idle,w.shots)
  assert.ok(preview.length>50&&!preview.wait)
  act(w,{dash:true})
  assert.deepEqual(me.p,start)
  assert.deepEqual(w.shots,[])
})

test('a held button fires again only when the last round is gone',()=>{
  const w=range(sample('Автомат')),aim={aim:0,fire:true},alive=[]
  let shots=0
  for(let i=0;i<60;i++){act(w,aim);shots+=kinds(w).filter(k=>k==='shot').length;alive.push(w.shots.length)}
  assert.ok(Math.max(...alive)===1&&shots>=2&&shots<8,String(shots))
})

test('the condition is checked once, when the event begins',()=>{
  const source=`let a, b
on.press("LMB", () => {
  if (a.alive) {
    a.burst()
    b = projectile.create({ speed: 300, energy: 10 })
  } else a = projectile.create({ speed: 80, energy: 20 })
})`
  const w=range(source)
  tap(w,'fire')
  assert.deepEqual(w.shots.map(s=>s.handle),['a'])
  // The burst takes the name away, the rest of its branch still runs and else does not.
  act(w,{fire:true})
  assert.deepEqual(w.shots.map(s=>s.handle),[undefined,'b'])
  assert.equal(w.lab.error,'')
})

test('a refused branch is cancelled as a whole and keeps the round',()=>{
  const w=range(sample('Метка возврата')),me=w.heroes[0]
  tap(w,'dash')
  act(w,{dash:true})
  assert.match(w.lab.error,/До прыжка ещё/)
  assert.equal(w.shots.length,1)
  me.energy=0
  act(w,{},JUMP_WAIT)
  act(w,{dash:true})
  assert.match(w.lab.error,/На прыжок нужно/)
  assert.equal(w.shots[0].handle,'mark')
})

test('a round of a rival with the same name does not count',()=>{
  const program=compile(sample('Мина по кнопке')),w=createBattle(program,[{name:'x',program}])
  w.shots.push({owner:2,p:{x:0,y:0},aim:0,speed:0,power:9,life:100,radius:9,turn:0,bounces:0,split:false,blast:false,born:0,handle:'mine'})
  assert.deepEqual([...live(w.shots,0)],[])
  act(w,{dash:true})
  assert.equal(w.shots.filter(s=>s.owner===0&&s.handle==='mine').length,1)
})

test('only one branch counts for the price of a button',()=>{
  const program=compile(sample('Мина по кнопке'))
  assert.equal(actionCost(program,'Space'),40)
  assert.equal(actionCost(program,'Space',new Set()),40)
  assert.equal(actionCost(program,'Space',new Set(['mine'])),0)
  const two=compile(`let a, b
on.press("LMB", () => {
  if (a.alive) b = projectile.create({ speed: 300, energy: 30 })
  else a = projectile.create({ speed: 300, energy: 20 })
  b = projectile.create({ speed: 300, energy: 5 })
})`)
  assert.equal(actionCost(two,'LMB'),35)
})

const wrap=body=>`let a, b\non.press("LMB", () => {\n${body}\n})`
const make=name=>name+' = projectile.create({ speed: 300, energy: 20 })'
test('text that would read differently from the game is refused with a reason',()=>{
  const bad=(source,reason)=>assert.throws(()=>compile(source),e=>e instanceof LabError&&reason.test(e.message),source)
  bad(wrap(make('a')+'\nif (a.alive) a.stop()'),/до команд/)
  bad(wrap('if (a.alive) a.burst()\nif (!a.alive) '+make('a')),/else/)
  bad(wrap(`if (a.alive) { if (b.alive) b.stop() }\n${make('a')}\n${make('b')}`),/вкладывать/)
  bad(wrap('if (c.alive) '+make('a')),/снаряд\.alive/)
  bad(wrap('if (a.age >= 5) '+make('a')),/снаряд\.alive/)
  bad(wrap('if (a.alive == 1) '+make('a')),/снаряд\.alive/)
  bad(wrap('if (b.alive) '+make('a')),/Нет создания снаряда b/)
  bad(wrap(make('a'))+'\non.tick(p => { if (p.near(50)) p.stop(); else p.burst() })',/без else/)
  bad(wrap(make('a'))+'\non.tick(p => { if (a.alive) p.stop() })',/Доступны p\.age/)
  // Another round, another button or a command that leaves the round alone do not matter.
  assert.equal(compile(wrap(make('b')+'\na.stop()\nif (a.alive) a.launch(500)\nelse '+make('a'))).ops.length,4)
})

test('data from outside obeys the same rules',()=>{
  const {ops}=compile(sample('Мина по кнопке')),read=list=>readProgram(JSON.parse(JSON.stringify({version:VERSION,ops:list})))
  assert.deepEqual(read(ops),compile(sample('Мина по кнопке')))
  const create={event:'press',key:'LMB',line:1,op:'create',handle:'a',speed:300,energy:20},stop={event:'press',key:'LMB',line:2,op:'stop',handle:'a'}
  for(const list of [[create,{...stop,alive:'a'}],[create,{...stop,alive:'x'}],[{...create,alive:'a',gone:'a'}],[{...create,gone:5}],[{...create,gone:''}],
    [create,{...stop,event:'tick',alive:'a'}]])assert.equal(typeof read(list),'string',JSON.stringify(list))
  // Foreign names cannot get into the editor through a condition either.
  const odd=read(ops.map(op=>({...op,handle:op.handle==='mine'?'if (1) {':op.handle,...(op.alive&&{alive:'if (1) {'}),...(op.gone&&{gone:'if (1) {'})})))
  assert.equal(typeof odd,'object')
  const text=written(odd)
  assert.doesNotMatch(text,/if \(1\)/)
  assert.deepEqual(compile(text).ops.map(o=>o.op),ops.map(o=>o.op))
  // Good names stay, even where the text needs another order of two sides.
  const {ops:mixed}=compile(wrap('if (a.alive) a.stop()\nif (!a.alive) '+make('b')+'\nif (a.alive) a.launch(500)')+'\non.press("Space", () => '+make('a')+')')
  const mine=written({version:VERSION,ops:mixed})
  assert.match(mine,/^let a, b\n/)
  assert.deepEqual(compile(mine).ops.map(o=>o.op),['stop','launch','create','create'])
})

test('blocks give a command its condition and take it back',()=>{
  const source=`let mine // метка
on.press("LMB", () => {
  mine = projectile.create({ speed: 300, energy: 20 }) // запуск
})`
  const set=(text,i,fields)=>{
    const result=revise(text,{set:i,op:{...compile(text).ops[i],...fields}})
    assert.equal(typeof result,'object',result)
    return result
  }
  const once=set(source,0,{gone:'mine'})
  assert.deepEqual(once,{source:source.replace('mine = proj','if (!mine.alive) mine = proj'),lost:false})
  assert.deepEqual(set(once.source,0,{gone:undefined}),{source,lost:false})
  const bare='let mine\non.press("LMB", () => mine = projectile.create({ speed: 300, energy: 20 }))'
  assert.match(set(bare,0,{gone:'mine'}).source,/=> \{\n {2}if \(!mine\.alive\) mine = .*\n\}\)$/)
  // A command behind the launch cannot ask about it any more.
  const two=revise(source,add(source,compile(source).ops,'stop','press','LMB')).source
  assert.match(revise(two,{set:1,op:{...compile(two).ops[1],alive:'mine'}}),/до команд/)
  // Two sides of one condition are printed as if and else.
  const button=sample('Мина по кнопке'),{ops}=compile(button)
  assert.equal(print(ops).split('else').length,2)
  // A launch takes its own commands along, but not a command that only watches it.
  assert.deepEqual(remove(ops,ops.findIndex(op=>op.op==='create')),{cut:[0,1,2]})
  assert.match(remove(compile(`let a, b
on.press("LMB", () => {
  if (!a.alive) b = projectile.create({ speed: 300, energy: 20 })
  a = projectile.create({ speed: 300, energy: 20 })
})`).ops,1),/зависит условие/)
  assert.ok(offered('hold').includes('create'))
  const held=revise(source,add(source,compile(source).ops,'create','hold','LMB'))
  assert.match(held.source,/on\.hold\("LMB", \(\) => \{\n {2}if \(!shot\.alive\) shot = /)
})

// Commands of an if and its else exclude each other, so only the order inside a side matters.
const settled=ops=>{
  const list=ops.map(({line,...op})=>JSON.parse(JSON.stringify(op))),out=[]
  const same=(a,b)=>b&&a.event===b.event&&a.key===b.key&&(a.alive??a.gone)!==undefined&&(a.alive??a.gone)===(b.alive??b.gone)
  for(let i=0;i<list.length;){
    let end=i+1
    while(same(list[i],list[end]))end++
    const part=list.slice(i,end)
    out.push(...part.filter(o=>o.alive!==undefined),...part.filter(o=>o.alive===undefined))
    i=end
  }
  return out
}
test('random conditions survive every edit of the blocks',()=>{
  let seed=11,total=0,conditions=0,refused=0
  const random=n=>((seed=Math.imul(seed,1103515245)+12345&0x7fffffff)>>>12)%n
  for(const name of ['Мина по кнопке','Метка возврата','Выстрел из засады','Автомат','Налёт','Косой дубль','Капкан'])for(let run=0;run<4;run++){
    let source=sample(name)
    for(let n=0;n<40;n++){
      const {ops}=compile(source),i=random(ops.length),op=ops[i],names=[...new Set(ops.filter(o=>o.op==='create').map(o=>o.handle))]
      const key=['LMB','Space','E'][random(3)],event=['press','hold','release'][random(3)],offers=offered(event),what=random(5)
      const j=ops.findIndex((o,j)=>j>i&&o.event===op.event&&o.key===op.key),watch=names[random(names.length)],side=random(3)
      const edit=what===0?add(source,ops,offers[random(offers.length)],event,key):what===1?remove(ops,i):what===2&&j>0?{swap:[i,j]}:
        {set:i,op:{...op,alive:side===1?watch:undefined,gone:side===2?watch:undefined}}
      if(typeof edit==='string')continue
      const result=revise(source,edit)
      if(typeof result==='string'){refused++;continue}
      const now=compile(result.source).ops
      assert.deepEqual(settled(now),settled(edited(ops,edit)),name+'\n'+result.source)
      assert.equal(typeof readProgram(JSON.parse(JSON.stringify({version:VERSION,ops:now}))),'object',result.source)
      assert.ok(written({version:VERSION,ops:now}),result.source)
      conditions+=now.filter(o=>o.alive??o.gone).length
      total++
      source=result.source
    }
  }
  assert.ok(total>400&&conditions>400&&refused>20,[total,conditions,refused].join())
})

test('the pilot uses both presses of a rival program',()=>{
  for(const [name,kind] of [['Мина по кнопке','blast'],['Выстрел из засады','shot']]){
    const program=compile(sample(name)),w=createBattle(program,[{name,program}])
    let blasts=0,launched=0
    for(let i=0;i<40*60;i++){
      step(w,bots(w))
      blasts+=w.effects.filter(e=>e.kind==='blast').length
      launched+=w.shots.some(s=>s.handle==='ball'&&s.speed*60===800)?1:0
    }
    assert.ok(kind==='blast'?blasts>0:launched>0,name)
  }
})
