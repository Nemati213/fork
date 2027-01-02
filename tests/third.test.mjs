import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,validInput,HZ} from '../src/abilities.ts'
import {compile,LabError,samples} from '../src/lab-compiler.ts'
import {actionCost,dashPreview,JUMP_WAIT,readProgram} from '../src/lab.ts'
import {retell} from '../src/lab-words.ts'
import {add,print,revise} from '../src/lab-blocks.ts'
import {actions,Controls,defaults} from '../src/controls.ts'
import {readSettings} from '../src/settings.ts'
import {bots,create,createBattle,createLab,step} from '../src/world.ts'
import {readInput,Room} from '../src/room.ts'
import {Attempt,trials} from '../src/trials.ts'
import {network,program,quiet,wire} from './network.mjs'

const sample=name=>samples.find(([n])=>n===name)[1]
const range=source=>createLab(compile(source))
const act=(w,input={},steps=1)=>{for(let i=0;i<steps;i++)step(w,{0:{...idle,...input}})}
const round=(name,energy=5)=>`${name} = projectile.create({ speed: 80, energy: ${energy} })`
const three=`let a, b, c
on.press("LMB", () => { ${round('a')} })
on.press("Space", () => { ${round('b')} })
on.press("E", () => { ${round('c')} })`

test('three buttons of one step act in a fixed order and each pays for itself',()=>{
  const w=range(three)
  act(w,{fire:true,dash:true,extra:true})
  assert.deepEqual(w.shots.map(s=>[s.handle,s.originKey]),[['b','Space'],['c','E'],['a','LMB']])
  assert.equal(w.lab.used,15)
  // Energy for two of them: the last one is refused alone.
  const poor=range(three)
  poor.heroes[0].energy=11
  act(poor,{fire:true,dash:true,extra:true})
  assert.deepEqual(poor.shots.map(s=>s.handle),['b','c'])
  assert.match(poor.lab.error,/^Строка 2 /)
})

test('press, hold and release of E follow each other, the tick and the hit know its rounds',()=>{
  const w=range(`let a, b
on.press("E", () => { ${round('a',20)} })
on.hold("E", () => { a.turnToward(input.cursor, 90) })
on.release("E", () => { a.stop() })
on.press("LMB", () => { ${round('b',20)} })
on.tick("E", p => { if (p.age >= 500) p.split(2, 40) })`)
  act(w,{extra:true})
  assert.ok(w.lab.extraDown&&!w.lab.down&&!w.lab.spaceDown)
  const [a]=w.shots,{aim}=a
  act(w,{extra:true,cursor:{x:-145,y:500}})
  assert.notEqual(w.shots[0].aim,aim)
  act(w)
  assert.equal(w.shots[0].speed,0)
  act(w,{fire:true})
  act(w,{},HZ/2)
  // The round of E has split by itself, the one of the mouse flies on.
  assert.deepEqual(w.shots.map(s=>s.handle).filter(Boolean),['b'])
  const hit=range(`let a, b
on.press("E", () => { a = projectile.create({ speed: 900, energy: 30 }) })
on.press("LMB", () => { b = projectile.create({ speed: 900, energy: 30 }) })
on.hit("E", p => p.slow(50, 1000))`)
  const aimed=Math.atan2(hit.heroes[1].p.y-hit.heroes[0].p.y,hit.heroes[1].p.x-hit.heroes[0].p.x)
  act(hit,{fire:true,aim:aimed},40)
  assert.ok(hit.heroes[1].hp<100&&!hit.heroes[1].slow)
  act(hit,{extra:true,aim:aimed},40)
  assert.ok(hit.heroes[1].slow)
})

test('a lost focus is no release of E',()=>{
  const w=range(`let a\non.press("E", () => { ${round('a',20)} })\non.release("E", () => { a.split(4, 90) })`)
  act(w,{extra:true})
  act(w,{cancelHeld:true})
  assert.equal(w.shots.length,1)
  assert.ok(!w.lab.extraDown)
  act(w)
  assert.equal(w.shots.length,1)
})

test('only the three known buttons compile, and data from outside is checked the same way',()=>{
  for(const key of ['e','Q','KeyE','Shift',''])
    assert.throws(()=>compile(three.replace('"E"',JSON.stringify(key))),e=>e instanceof LabError&&e.line===4&&/"E"/.test(e.message),key)
  const good=compile(three)
  assert.equal(typeof readProgram(wire(good)),'object')
  for(const key of ['Q','e',null,5,['E']]){
    const bad=wire(good)
    bad.ops[2].key=key
    assert.equal(typeof readProgram(bad),'string',JSON.stringify(key))
  }
})

test('the price and the preview belong to one button',()=>{
  const p=compile(`let a, b
on.press("Space", () => { self.dash("aim", 100) })
on.press("E", () => { ${round('a')}\nself.dash("aim", 200) })
on.press("LMB", () => { ${round('b',30)} })`),start={x:-145,y:40}
  assert.deepEqual(['LMB','Space','E'].map(key=>actionCost(p,key)),[30,13,55])
  const short=dashPreview(p,start,idle),long=dashPreview(p,start,idle,[],false,'E')
  assert.deepEqual([short.length,short.total].map(Math.round),[100,13])
  assert.deepEqual([long.length,long.total].map(Math.round),[200,55])
  assert.equal(dashPreview(compile(three),start,idle,[],false,'E'),undefined)
})

test('a press of E starts a trial and counts as a touched key',()=>{
  const waiting=new Attempt(trials.find(t=>t.id==='guard'),compile(three))
  for(let i=0;i<30;i++)waiting.step(idle)
  assert.equal(waiting.run.ticks,0)
  waiting.step({...idle,extra:true})
  assert.equal(waiting.run.ticks,1)
  const ambush=new Attempt(trials.find(t=>t.id==='ambush'),compile(three))
  for(let i=0;i<30;i++)ambush.step(idle)
  assert.equal(ambush.run.quiet,30)
  ambush.step({...idle,extra:true})
  assert.equal(ambush.run.quiet,0)
})

test('the key, its new binding and the round button on a phone press E, a kit does not notice',()=>{
  const c=new Controls()
  assert.equal(actions.length,defaults.length)
  // Without the button the input looks as before, so nothing extra travels over the network.
  assert.ok(!('extra' in c.sample(0,0,false)))
  c.press('KeyE');c.release('KeyE')
  assert.equal(c.sample(0,0,false).extra,true)
  assert.ok(!('extra' in c.sample(0,0,false)))
  c.bindings[11]='KeyQ'
  c.press('KeyE')
  assert.ok(!('extra' in c.sample(0,0,false)))
  c.press('KeyQ')
  assert.equal(c.sample(0,0,false).extra,true)
  c.clear();c.sample(0,0,false)
  c.button(7,'ExtraButton')
  for(let i=0;i<3;i++)assert.equal(c.sample(0,0,false).extra,true)
  c.up(7)
  assert.ok(!('extra' in c.sample(0,0,false)))
  const a=create(),b=create()
  for(let i=0;i<60;i++){step(a,{0:{...idle,x:1,fire:true,extra:true}});step(b,{0:{...idle,x:1,fire:true}})}
  assert.deepEqual(a,b)
})

test('keys stored before the third button stay, and E goes to a free one',()=>{
  const read=keys=>readSettings(JSON.stringify({keys})).keys
  const old=defaults.slice(0,11).with(0,'KeyI')
  assert.deepEqual(read(old),[...old,'KeyE'])
  assert.deepEqual(read(old.with(5,'KeyE')),[...old.with(5,'KeyE'),'KeyQ'])
  // Somebody may have taken all the near ones.
  const taken=[...'EQRCXZTGVBN'].map(k=>'Key'+k)
  assert.deepEqual(read(taken),[...taken,'KeyM'])
  assert.deepEqual(read(old.with(1,'KeyI')),defaults)
})

test('the host takes the third button from a player and drops everything that only looks like it',()=>{
  assert.equal(readInput({...idle,seq:1,extra:true}).extra,true)
  for(const extra of [false,1,'yes',null,{}])assert.ok(!('extra' in readInput({...idle,seq:1,extra})),JSON.stringify(extra))
  assert.ok(validInput({...idle,extra:true})&&!validInput({...idle,extra:1}))
  // Merged steps lose neither the press nor the release.
  const room=new Room(),seat=room.join('А',program('Капкан'),'t')
  for(let seq=1;seq<=12;seq++)room.receive(seat,[{...idle,seq,...(seq===5&&{extra:true})}])
  assert.equal(seat.queue.filter(i=>i.extra).length,1)
  assert.ok(!seat.queue.at(-1).extra)
})

test('over the network E is foreseen by the player and paid once',()=>{
  for(const rtt of [0,80,160]){
    const source=`let a, b
on.press("E", () => { a = projectile.create({ speed: 200, energy: 30 }) })
on.hold("E", () => { a.turnToward(input.cursor, 120) })
on.release("E", () => { a.split(3, 60) })`
    const net=network([{loadout:{program:compile(source),title:'E'},
      play:t=>({...idle,cursor:{x:500,y:200},...(t>=70&&t<100&&{extra:true})})}],{rtt,jitter:rtt/4})
    quiet(net.room)
    net.run(1,72)
    const {remote,seat}=net.links[0]
    assert.equal(remote.mini.shots.length,1,'rtt '+rtt)
    net.run(72,99)
    assert.ok(net.room.world.codes[seat.id].extraDown&&remote.mini.codes[0].extraDown)
    net.run(99,118)
    const mine=net.room.world.shots.filter(s=>s.owner===seat.id)
    assert.equal(mine.length,3)
    assert.equal(net.room.world.codes[seat.id].used,30)
    assert.equal(remote.mini.shots.length,3)
  }
})

test('the examples do with three buttons what they promise',()=>{
  // The mine pulls while E is held and goes off at the second press of Space.
  const w=range(sample('Капкан')),foe=w.heroes[1]
  w.heroes[0].p={x:foe.p.x-120,y:foe.p.y}
  act(w,{dash:true});act(w)
  const from=foe.p.x
  act(w,{extra:true},40)
  assert.ok(from-foe.p.x>40,'pulled by '+(from-foe.p.x))
  act(w,{dash:true})
  act(w,{},12)
  assert.ok(foe.hp<100)
  // Frost, then a dash to the target, then the shot at close range.
  const raid=range(sample('Ледяной налёт')),[me,target]=raid.heroes
  me.p={x:target.p.x-260,y:target.p.y}
  act(raid,{extra:true});act(raid,{},30)
  assert.ok(target.slow)
  act(raid,{dash:true})
  assert.ok(target.p.x-me.p.x<110)
  const {hp}=target
  act(raid,{fire:true},20)
  assert.ok(hp-target.hp>20)
  const kit=range(sample('Три кнопки'))
  act(kit,{extra:true})
  assert.equal(kit.shots[0].field.mode,'reflect')
  act(kit,{dash:true})
  assert.ok(kit.effects.some(e=>e.kind==='dash'))
  act(kit,{fire:true})
  assert.deepEqual(kit.shots.map(s=>s.originKey),['E','LMB'])
})

test('blocks and words speak about E',()=>{
  const source=sample('Ракета и отскок'),{ops}=compile(source),edit=add(source,ops,'dash','press','E')
  const result=revise(source,edit)
  assert.ok(result.source.startsWith(source)&&/on\.press\("E", \(\) => \{\n  self\.dash/.test(result.source))
  assert.equal(compile(print(compile(result.source).ops)).ops.at(-1).key,'E')
  const titles=retell(compile(sample('Ледяной налёт'))).map(c=>c.title)
  assert.deepEqual(titles,['Нажмите E','Снаряд E попал во врага','Нажмите Space','Нажмите ЛКМ'])
  assert.ok(retell(compile(sample('Капкан'))).some(c=>c.title==='Держите E'))
})

test('a rival uses his third button and still shoots',()=>{
  for(const name of ['Три кнопки','Ледяной налёт','Капкан']){
    const rival=compile(sample(name)),w=createBattle(rival,[{name,program:rival}])
    let held=0,fired=0
    for(let i=0;i<40*HZ;i++){
      const input=bots(w)
      held+=Object.values(input).filter(v=>v.extra).length
      fired+=Object.values(input).filter(v=>v.fire).length
      step(w,input)
    }
    assert.ok(held>0&&fired>20,name+' '+held+' '+fired)
  }
  // Nobody else gets a new field in his input.
  const w=createBattle(compile(sample('Мина')))
  for(let i=0;i<10*HZ;i++){
    const input=bots(w)
    assert.ok(Object.values(input).every(v=>!('extra' in v)))
    step(w,input)
  }
})

test('the pilot lets a pearl of E rest before he jumps',()=>{
  const source=`let a, b
on.press("E", () => { ${round('a')}\na.stop() })
on.release("E", () => { self.jump(a) })
on.press("LMB", () => { b = projectile.create({ speed: 620, energy: 20 }) })`
  const p=compile(source),w=createBattle(p,[{name:'Я',program:p}])
  let jumps=0
  for(let i=0;i<60*HZ;i++){step(w,bots(w));jumps+=w.effects.filter(e=>e.kind==='jump').length}
  assert.ok(jumps>0,'jumps '+jumps+', wait '+JUMP_WAIT)
})
