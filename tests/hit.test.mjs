import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples,LabError} from '../src/lab-compiler.ts'
import {idle,HZ,MAX_SHOTS} from '../src/abilities.ts'
import {createBattle,createLab,labState,step} from '../src/world.ts'
import {DOSE,DRIP,MAX_POISON,PUSH_LIMIT,readProgram,slowCost,stronger,VERSION} from '../src/lab.ts'
import {Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'

const dart=(hit,{speed=600,energy=40,more=''}={})=>`let a
on.press("LMB", () => { a = projectile.create({speed: ${speed}, energy: ${energy}}) })
${more}
on.hit(p => { ${hit} })`
// Heroes stand on open ground of the arena center, everything else is away.
function arena(codes,places){
  const w=createBattle(compile(Object.values(codes)[0]))
  w.codes=Object.fromEntries(Object.entries(codes).map(([id,code])=>[id,labState(compile(code))]))
  w.crates=[];w.gems=[]
  for(const h of w.heroes){
    h.dead=h.id in places?0:1e6;h.shield=0
    if(h.id in places)h.p=h.prev={...places[h.id]}
  }
  return w
}
const fire={...idle,fire:true,cursor:{x:0,y:0}}
const until=(w,inputs,done,limit=HZ*4)=>{
  for(let i=0;i<limit;i++){
    step(w,inputs)
    if(done(w))return i
  }
  assert.fail('nothing happened')
}
const met=w=>w.effects.some(e=>e.kind==='hit')
const row=[{x:-145,y:40},{x:20,y:40}]

test('a hit pays for its effects with its own damage and only a direct hit counts',()=>{
  const w=arena({0:dart('p.slow(40, 1000); p.poison(10); p.drain(6)')},{...row})
  until(w,{0:fire},met)
  const [me,foe]=w.heroes
  // 40 at launch, 8 for the slow, 10 and 6 for the rest.
  assert.equal(foe.hp,100-(40-8-10-6))
  assert.deepEqual(foe.slow,[40,60])
  assert.deepEqual(foe.poison,[[0,15]])
  assert.equal(foe.energy,94)
  assert.equal(w.shots.length,0)
  assert.match(w.codes[0].notice,/урон 16 · замедление 40% · яд 15 · кража 6/)
  assert.ok(me.energy>66&&me.energy<=100)
  // Fragments, bullets of an object and bursts are plain rounds.
  for(const [more,energy] of [['on.tick(p => { if (p.age >= 60) p.split(2, 0) })',40],['on.tick(p => p.shoot(8, 4000))',40],
    ['on.tick(p => { if (p.near(120)) p.burst() })',40]]){
    const plain=arena({0:dart('p.slow(60, 2000)',{more,energy,speed:more.includes('shoot')?80:600})},{...row})
    until(plain,{0:fire},met)
    assert.equal(plain.heroes[1].slow,undefined,more)
  }
})

test('without energy or room the whole handler is cancelled and the hit stays ordinary',()=>{
  const w=arena({0:dart('p.slow(10, 200); p.drain(40)',{energy:30})},{...row})
  until(w,{0:fire},met)
  assert.equal(w.heroes[1].hp,70)
  assert.equal(w.heroes[1].slow,undefined)
  assert.equal(w.heroes[1].energy,100)
  assert.match(w.codes[0].error,/Строка 4 · .*41 энергии, осталось 29/)
  const full=arena({0:dart('p.split(4, 60)')},{...row})
  step(full,{0:fire})
  const still={owner:0,aim:0,speed:0,radius:5,power:1,life:200,turn:0,bounces:0,split:false,blast:false}
  for(let i=0;i<MAX_SHOTS-3;i++)full.shots.push({...still,p:{x:-145,y:40}})
  until(full,{0:fire},met)
  assert.match(full.codes[0].error,/Лимит 36/)
  assert.equal(full.heroes[1].hp,60)
  full.shots.pop()
})

test('walking slows down, a dash does not, the strongest slow wins',()=>{
  const w=arena({0:dart('p.slow(50, 1000)')},{...row})
  until(w,{0:fire},met)
  const [,foe]=w.heroes,right={0:fire,1:{...idle,y:1}}
  let steps=0
  for(let y=foe.p.y;foe.slow;y=foe.p.y,steps++){
    step(w,right)
    assert.ok(Math.abs(foe.p.y-y-2.35)<1e-9)
  }
  assert.equal(steps,HZ)
  const y=foe.p.y
  step(w,right)
  assert.ok(Math.abs(foe.p.y-y-4.7)<1e-9)
  foe.slow=[60,30]
  const start=foe.p.x
  step(w,{0:fire,1:{...idle,x:-1,dash:true}})
  assert.ok(start-foe.p.x>100,'a dash keeps its length')
  assert.deepEqual(stronger([50,10],[40,99]),[50,10])
  assert.deepEqual(stronger([40,99],[50,10]),[50,10])
  assert.deepEqual(stronger([40,10],[40,30]),[40,30])
  assert.equal(slowCost({percent:60,time:2000}),24)
})

test('a slowed hero still walks out of any number of wells',()=>{
  const w=arena({0:'let a\non.press("LMB", () => { a = projectile.create({speed: 80, energy: 90}); a.stop() })\non.tick(p => p.push(220, -200))',
    2:'let a\non.press("LMB", () => { a = projectile.create({speed: 80, energy: 90}); a.stop() })\non.tick(p => p.push(220, -200))'},
  {0:{x:-100,y:40},1:{x:0,y:40},2:{x:-100,y:60}})
  const foe=w.heroes[1]
  step(w,{0:fire,2:fire})
  for(let i=0;i<30;i++){
    foe.slow=[60,9]
    const {x}=foe.p
    step(w,{0:fire,2:fire,1:{...idle,x:1}})
    assert.ok(foe.p.x>x,'step '+i)
    assert.ok(foe.p.x-x>=(4.7-PUSH_LIMIT)*.4-1e-9)
  }
})

test('poison drips at one speed, more of it lasts longer',()=>{
  const w=arena({0:dart('p.poison(30)')},{...row})
  until(w,{0:fire},met)
  const foe=w.heroes[1],hp=foe.hp,ticks=[]
  assert.equal(hp,90)
  until(w,{},()=>{
    if(met(w))ticks.push([w.tick%DRIP,w.effects.find(e=>e.kind==='hit').amount])
    return !foe.poison
  })
  assert.equal(foe.hp,hp-45)
  assert.ok(ticks.every(([rest,n])=>!rest&&n===DOSE)&&ticks.length===9)
  const more=arena({0:dart('p.poison(40)',{energy:50})},{...row})
  until(more,{0:fire},met)
  until(more,{},()=>!more.heroes[0].cool&&more.heroes[0].energy>60)
  until(more,{0:fire},w=>w.effects.some(e=>e.kind==='hit'&&e.amount>=10))
  assert.ok(more.heroes[1].poison[0][1]<=MAX_POISON)
})

test('poison never takes the last point, for any number of attackers',()=>{
  const venom=dart('p.poison(30)')
  const w=arena({0:venom,2:venom},{0:{x:-145,y:40},1:{x:0,y:40},2:{x:145,y:40}})
  until(w,{0:fire,2:{...fire,aim:Math.PI}},w=>w.heroes[1].poison?.length===2)
  const foe=w.heroes[1]
  // The attacker may already be gone, his poison stays.
  foe.hp=14;w.heroes[0].hp=0;w.heroes[0].dead=300
  until(w,{},()=>{
    assert.ok(foe.hp>=1&&!foe.dead)
    return !foe.poison
  })
  assert.equal(foe.hp,2)
  // One attacker leaves exactly one point, and then any hit counts as usual.
  foe.poison=[[2,20]]
  until(w,{},()=>!foe.poison)
  assert.equal(foe.hp,1)
  foe.poison=[[2,60]]
  until(w,{2:{...fire,aim:Math.PI}},()=>foe.dead)
  assert.equal(foe.killer,2)
  assert.equal(foe.poison,undefined)
  until(w,{},()=>!foe.dead)
  assert.equal(foe.hp,100)
})

test('drained energy only moves, a mutual drain and a crowd share it for any hero numbers',()=>{
  const drain=dart('p.drain(30)')
  const run=(a,b,c)=>{
    const w=arena({[a]:drain,[b]:drain},{[a]:{x:-100,y:40},[b]:{x:100,y:40},[c]:{x:0,y:40}})
    const by=id=>w.heroes.find(h=>h.id===id)
    by(c).energy=0
    for(let i=0;i<40;i++){
      by(c).energy=Math.min(by(c).energy,20)
      const before=[a,b,c].reduce((n,id)=>n+by(id).energy,0)
      step(w,{[a]:fire,[b]:{...fire,aim:Math.PI}})
      if(met(w))assert.ok([a,b,c].reduce((n,id)=>n+by(id).energy,0)<=before+3*.95+1e-6)
    }
    assert.ok(by(c).hp<100)
    return [a,b,c].map(id=>[by(id).energy,by(id).hp])
  }
  const expected=run(0,1,2)
  assert.equal(expected[0][0],expected[1][0])
  assert.deepEqual(run(2,1,0),expected)
  assert.deepEqual(run(1,2,0),expected)
  // Two rounds pass each other and both land in one step.
  const both=arena({0:drain,1:drain},{0:{x:-80,y:40},1:{x:80,y:40}})
  until(both,{0:fire,1:{...fire,aim:Math.PI}},met)
  assert.equal(both.heroes[0].energy,both.heroes[1].energy)
  assert.equal(both.heroes[0].hp,90)
  assert.equal(both.heroes[1].hp,90)
})

test('fragments of a hit pass its target once, share the energy and hurt the next hero',()=>{
  const w=arena({0:dart('p.split(3, 0)',{energy:43})},{0:{x:-145,y:40},1:{x:-40,y:40},2:{x:60,y:40}})
  until(w,{0:fire},met)
  assert.equal(w.heroes[1].hp,90)
  assert.deepEqual(w.shots.map(s=>s.power),[11,11,11])
  assert.ok(w.shots.every(s=>s.skip===1&&s.born===undefined&&s.owner===0))
  until(w,{},w=>!w.shots.length)
  assert.equal(w.heroes[1].hp,90)
  assert.equal(w.heroes[2].hp,67)
})

test('a burst in the handler goes off at once and shares the damage nearby',()=>{
  const w=arena({0:dart('p.drain(6); p.burst()')},{0:{x:-145,y:40},1:{x:0,y:40},2:{x:40,y:80}})
  until(w,{0:fire},met)
  assert.ok(w.effects.some(e=>e.kind==='blast'))
  assert.equal(w.heroes[1].hp+w.heroes[2].hp,200-30)
  assert.equal(w.heroes[1].energy,94)
  assert.equal(w.heroes[2].energy,100)
})

test('a key and an age select the rounds, a mirrored round works for nobody',()=>{
  const code=`let a, b
on.press("LMB", () => { a = projectile.create({speed: 600, energy: 20}) })
on.press("Space", () => { b = projectile.create({speed: 600, energy: 20}) })
on.hit("Space", p => { if (p.age >= 200) p.slow(30, 500) })`
  for(const [input,x,slowed] of [[fire,20,false],[{...idle,dash:true},20,true],[{...idle,dash:true},-60,false]]){
    const w=arena({0:code},{0:row[0],1:{x,y:40}})
    until(w,{0:input},met)
    assert.equal(!!w.heroes[1].slow,slowed)
  }
  const w=arena({0:dart('p.slow(60, 2000)'),1:'let s\non.press("LMB", () => { s = projectile.create({speed: 80, energy: 90}); s.stop(); s.field(60, "reflect") })'},{...row})
  step(w,{1:fire})
  until(w,{0:fire,1:fire},met)
  assert.ok(w.heroes[0].hp<100)
  assert.equal(w.heroes[0].slow,undefined)
  assert.equal(w.heroes[1].slow,undefined)
})

test('a round keeps its effects after the death of its author',()=>{
  const outcome=dead=>{
    const w=arena({0:dart('p.slow(60, 2000); p.drain(5)',{speed:300,energy:60})},{0:{x:-100,y:40},1:{x:60,y:40}})
    step(w,{0:fire})
    w.heroes[0].dead=dead
    until(w,{},met)
    const {hp,slow,energy}=w.heroes[1]
    return {hp,slow,energy}
  }
  assert.equal(outcome(0).hp,100-(60-24-5))
  assert.deepEqual(outcome(500),outcome(0))
})

test('the kill belongs to a hit, not to stronger poison in the same step',()=>{
  const w=arena({0:dart('p.poison(10)'),2:dart('p.poison(1)')},{0:{x:-145,y:140},1:{x:0,y:40},2:{x:-90,y:40}}),foe=w.heroes[1]
  while(w.tick%DRIP!==DRIP-1)step(w,{})
  foe.hp=6
  foe.poison=[[0,60]]
  w.shots.push({owner:2,p:{x:-10,y:40},aim:0,power:1,life:50,radius:5,speed:9,turn:0,bounces:0,split:false,blast:false})
  step(w,{})
  assert.ok(foe.dead)
  assert.equal(foe.killer,2)
  assert.deepEqual([w.heroes[0].kills,w.heroes[2].kills],[0,1])
  assert.deepEqual(w.effects.find(e=>e.kind==='hit').parts,[[0,5],[2,1]])
})

test('a round absorbed in the same step frees its place for the fragments',()=>{
  const code=`let a, b
on.press("LMB", () => {
  a = projectile.create({speed: 600, energy: 40})
  b = projectile.create({speed: 600, energy: 1, angle: 180})
})
on.hit(p => p.split(36, 0))`
  const wall='let s\non.press("LMB", () => { s = projectile.create({speed: 80, energy: 90}); s.stop(); s.field(60, "absorb") })'
  const w=arena({0:code,2:wall},{0:{x:0,y:40},1:{x:50,y:40},2:{x:-85,y:40}})
  step(w,{2:fire})
  until(w,{0:fire,2:fire},met)
  assert.equal(w.codes[2].blocked,1)
  assert.equal(w.codes[0].error,'')
  assert.equal(w.heroes[1].hp,99)
  assert.equal(w.shots.filter(s=>s.owner===0).length,MAX_SHOTS)
})

test('the author of a round sees it split in the target once',()=>{
  const room=new Room(),load={program:compile(dart('p.split(2, 0)',{energy:30})),title:'x'}
  const wire=v=>JSON.parse(JSON.stringify(v)),MS=1000/HZ
  const seats=[room.join('A',load,'a'),room.join('B',load,'b')],view=new Remote(1,wire(load))
  room.tick()
  for(const h of room.world.heroes){
    if(h.id>1)h.dead=1e7
    else{h.p=h.prev={...row[1-h.id]};h.shield=0}
  }
  const seen=[]
  for(let t=1;t<60;t++){
    room.receive(seats[1],wire([view.tick({...idle,fire:t===5,cursor:{x:20,y:40}})]))
    room.tick()
    if(t%2===0)view.receive(wire(room.snapshot(seats[1])),t*MS)
    seen.push(...view.effects(t*MS).filter(e=>e.kind==='split'))
  }
  assert.equal(room.hero(0).hp,90)
  // On this screen the author is hero 0 and the target has taken number 1.
  assert.deepEqual(seen.map(({id,source})=>[id,source]),[[0,1]])
})

test('the compiler and outside data accept only what a hit can do',()=>{
  for(const [body,reason] of [['p.stop()',/on\.hit доступны/],['p.push(100, 100)',/on\.hit доступны/],['p.slow(5, 500)',/percent/],['p.slow(40, 100)',/time/],
    ['p.poison(41)',/amount/],['p.drain(0)',/amount/],['if (p.near(50)) p.burst()',/рядом/],['a = projectile.create({speed: 100, energy: 5})',/нельзя создавать/],
    ['p.freeze(1)',/on\.hit доступны/],['a.drain(5)',/Вызовите метод у p/]])
    assert.throws(()=>compile(dart(body)),e=>e instanceof LabError&&reason.test(e.message),body)
  assert.throws(()=>compile(dart('p.burst()',{more:'on.tick(q => q.slow(40, 500))'})),/только в on\.hit/)
  const good=compile(dart('p.slow(40, 1000)'))
  assert.deepEqual(readProgram(JSON.parse(JSON.stringify(good))),good)
  const op=good.ops.at(-1)
  for(const bad of [{...op,percent:99},{...op,time:'1000'},{...op,event:'tick'},{...op,near:50},{...op,op:'drain'},{...op,op:'turn',rate:10}])
    assert.equal(typeof readProgram({version:VERSION,ops:[good.ops[0],bad]}),'string',JSON.stringify(bad))
})

test('every hit example does in Lab what its name says',()=>{
  const play=name=>{
    const w=createLab(compile(samples.find(([n])=>n===name)[1])),marks=new Set()
    w.heroes[0].p=w.heroes[0].prev={x:0,y:40}
    for(let i=0;i<HZ*3;i++){
      step(w,{0:{...idle,fire:i<3,cursor:{x:300,y:40}}})
      if(w.heroes[1].slow)marks.add('slow')
      if(w.heroes[1].poison)marks.add('poison')
      if(w.heroes[1].energy<100)marks.add('drain')
      if(w.shots.some(s=>s.skip===1))marks.add('split')
    }
    assert.equal(w.lab.error,'')
    return [...marks]
  }
  assert.deepEqual(['Заморозка','Ядовитый шип','Кража энергии','Насквозь'].map(play),[['slow'],['poison'],['drain'],['split']])
})

test('a slowed and poisoned player is predicted without a jump, others see the marks',()=>{
  const wire=v=>JSON.parse(JSON.stringify(v)),MS=1000/HZ
  const room=new Room(),load={program:compile(dart('p.slow(60, 2000); p.poison(10)')),title:'x'}
  // Seat 0 attacks, so its number is swapped on the screen of the victim.
  const seats=[room.join('A',load,'a'),room.join('B',load,'b')],views=seats.map(s=>new Remote(s.id,wire(s.loadout)))
  room.tick()
  for(const h of room.world.heroes){
    if(h.id>1)h.dead=1e7
    else{h.p=h.prev={...row[h.id]};h.shield=0}
  }
  let slowed=0,worst=0,hp=100,marked=0
  for(let t=1;t<HZ*4;t++){
    const now=t*MS
    views.forEach((v,i)=>{
      v.settle(MS/1000)
      room.receive(seats[i],wire([v.tick(i?{...idle,y:t<45?0:t%80<40?1:-1}:{...idle,fire:t===20,cursor:{x:0,y:40}})]))
    })
    room.tick()
    if(t%2===0)views.forEach((v,i)=>v.receive(wire(room.snapshot(seats[i])),now))
    const me=views[1].mini.heroes[0]
    if(me.slow){
      slowed++
      if(slowed>3)worst=Math.max(worst,Math.hypot(views[1].offset.x,views[1].offset.y))
      assert.ok(!me.poison||me.poison[0][0]===1)
    }
    assert.ok(me.hp<=hp);hp=me.hp
    const seen=views[0].view(now)?.heroes.find(h=>h.id===1)
    if(seen?.slow){marked++;assert.equal(seen.slow[0],60)}
    if(t>5)assert.equal(views[0].view(now)?.heroes[0].slow,undefined)
  }
  assert.ok(slowed>100&&marked>100,slowed+' '+marked)
  assert.ok(worst<.5,String(worst))
  assert.equal(room.hero(1).hp,hp)
  assert.equal(hp,100-(40-24-10)-15)
})
