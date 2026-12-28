import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples,LabError} from '../src/lab-compiler.ts'
import {HZ,idle,price,SKILL_COOLDOWN} from '../src/abilities.ts'
import {bots,create,createBattle,createLab,labState,step} from '../src/world.ts'
import {berth,dashPreview,JUMP_COST,JUMP_WAIT,jumpCost,readProgram,VERSION} from '../src/lab.ts'
import {along,distance,valid,walls} from '../src/map.ts'
import {Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'

const pearl=(speed=300,energy=10,more='')=>`let a
on.press("Space", () => { a = projectile.create({speed: ${speed}, energy: ${energy}${more}}) })
on.release("Space", () => self.jump(a))`
const throwing=(hold,rest={})=>t=>({...idle,...rest,dash:t<hold})
function lab(code,p={x:0,y:40}){
  const w=createLab(compile(code)),me=w.heroes[0]
  me.p=me.prev={...p}
  return w
}
const run=(w,steps,act)=>{for(let t=0;t<steps;t++)step(w,{0:act(t)})}

test('the hero takes the place of his round, pays for the way and shares the cooldown with a dash',()=>{
  const w=lab(pearl()+'\non.press("LMB", () => self.dash("back", 80))'),me=w.heroes[0]
  // Both enemies on the line are out of the game.
  for(const h of w.heroes)if(h.id)h.dead=1e6
  run(w,30,throwing(40,{x:1}))
  const {x}=me.p,shot=w.shots[0],preview=dashPreview(w.lab.program,me.p,idle,w.shots)
  assert.equal(preview.end.x,shot.p.x)
  assert.equal(preview.cost,preview.total)
  run(w,11,t=>throwing(10,{x:1})(t))
  const way=me.p.x-x
  assert.ok(way>40)
  assert.deepEqual(me.prev,me.p)
  assert.equal(w.shots.length,0,'the round is used up')
  const e=w.effects.find(e=>e.kind==='jump')
  assert.deepEqual(e.end,me.p)
  // The walk of this step is replaced, as with a dash.
  const cost=price(distance(e.p,e.end))+JUMP_COST
  assert.equal(w.lab.used,10+cost)
  assert.equal(me.dashCool,SKILL_COOLDOWN)
  assert.equal(jumpCost(240),82)
  step(w,{0:{...idle,fire:true}})
  assert.match(w.lab.error,/Рывок заряжается/)
})

test('a jump needs a quarter second of flight or a quarter second at rest before point-blank fire',()=>{
  assert.equal(JUMP_WAIT,HZ/4)
  for(const stop of [false,true])for(const early of [false,true]){
    // The destination is 42 from the victim. One frame of flight suffices to hit.
    const code=pearl(stop?900:480,6)+(stop?'\non.tick("Space", p => { if (p.age >= 133) p.stop() })':'')+
      '\nlet b\non.press("LMB", () => { b = projectile.create({speed: 900, energy: 70}) })'
    const w=createBattle(compile(code)),[me,foe]=w.heroes
    w.crates=[];w.gems=[]
    for(const h of w.heroes)if(h.id>1)h.dead=1e6
    me.p=me.prev={x:0,y:40}
    foe.p=foe.prev={x:162,y:40}
    const hold=(stop?8:0)+JUMP_WAIT-Number(early)
    run(w,hold,throwing(hold))
    assert.equal(dashPreview(w.codes[0].program,me.p,idle,w.shots).wait,Number(early))
    step(w,[{...idle,fire:true},idle])
    assert.equal(foe.hp,early?100:30)
    assert.equal(me.p.x,early?0:120)
    assert.equal(me.dashCool,early?0:SKILL_COOLDOWN)
    if(early){
      assert.match(w.codes[0].error,/До прыжка/)
      assert.ok(w.shots.some(s=>s.handle==='a'))
      assert.equal(w.codes[0].used,76,'only the independent launch is paid for')
    }
  }
})

test('an early press rolls back its shot and can be retried on the same beacon',()=>{
  const w=lab(`let a, b
on.press("LMB", () => { a = projectile.create({speed: 300, energy: 5}); a.stop() })
on.press("Space", () => { self.jump(a); b = projectile.create({speed: 500, energy: 40}) })`)
  step(w,[{...idle,fire:true}])
  step(w,[{...idle,dash:true}])
  assert.equal(w.lab.used,5)
  assert.equal(w.shots.length,1)
  assert.match(w.lab.error,/До прыжка/)
  run(w,JUMP_WAIT-2,()=>idle)
  step(w,[{...idle,dash:true}])
  assert.equal(w.lab.used,5+JUMP_COST+40)
  assert.equal(w.shots[0].handle,'b')
})

test('a jump crosses a wall and always ends on free ground',()=>{
  // Thrown over the corner of a block, the hero lands behind it.
  const block=walls.find(v=>v.x===345),w=lab(pearl(200).replace('on.release',`on.hold("Space", () => a.turnToward(input.cursor, 720))\non.release`),{x:418,y:-105})
  for(const h of w.heroes)if(h.id)h.dead=1e6
  const at=s=>!s||s.p.x<530&&s.p.y<0?{x:560,y:-60}:s.p.y<70&&s.p.x>460?{x:530,y:140}:{x:418,y:95}
  let landed
  for(let t=0;t<230&&!landed;t++){
    const s=w.shots[0],arrived=s&&s.p.y>70&&s.p.x<450
    step(w,{0:{...idle,dash:!arrived,cursor:at(s)}})
    landed=w.effects.find(e=>e.kind==='jump')
  }
  assert.ok(landed,w.lab.error)
  const {p}=w.heroes[0]
  assert.ok(p.y>block.y+block.h&&valid(p))
  // Next to a wall the round fits and the hero does not.
  let moved=0
  for(const v of walls)for(const [x,y,aim] of [[v.x-10,v.y+v.h/2,0],[v.x+v.w+10,v.y+v.h/2,Math.PI],[v.x+v.w/2,v.y-10,Math.PI/2]]){
    const spot=berth({p:{x,y},aim})
    if(!spot)continue
    moved++
    assert.ok(valid(spot)&&distance(spot,{x,y})<=48)
  }
  assert.ok(moved>walls.length)
  assert.deepEqual(berth({p:{x:0,y:40},aim:1}),along({x:0,y:40},1,0))
})

test('a refused jump changes nothing and the hero walks on',()=>{
  const lone=lab(pearl().split('\n')[0]+'\non.press("LMB", () => { a = projectile.create({speed: 80, energy: 1}) })\non.press("Space", () => self.jump(a))'),me=lone.heroes[0]
  step(lone,{0:{...idle,dash:true,x:1}})
  assert.match(lone.lab.error,/Снаряда a нет на поле/)
  assert.ok(me.p.x>4&&!me.dashCool&&lone.lab.used===0)
  const poor=lab(pearl(300,40)),hero=poor.heroes[0]
  for(const h of poor.heroes)if(h.id)h.dead=1e6
  run(poor,35,throwing(99))
  hero.energy=5
  step(poor,{0:{...idle,x:1}})
  assert.match(poor.lab.error,/На прыжок нужно \d+ энергии/)
  assert.equal(poor.shots.length,1,'the round flies on')
  assert.ok(hero.p.x>4&&hero.energy>5&&!hero.dashCool)
})

test('nothing on the way hits a jumping hero, everything at the new place does',()=>{
  const fight=(wall,place)=>{
    const w=createBattle(compile(pearl(600,10)))
    w.crates=[];w.gems=[]
    for(const h of w.heroes){h.dead=h.id?1e6:0;h.shield=0}
    const me=w.heroes[0]
    me.p=me.prev={x:-100,y:40}
    run(w,16,throwing(99))
    // A row of still rounds of another hero across the way or around the landing.
    for(const x of wall)w.shots.push({owner:5,p:{x,y:40},aim:0,speed:0,power:3,life:99,radius:5,turn:0,bounces:0,split:false,blast:false})
    step(w,{0:idle})
    assert.ok(w.effects.some(e=>e.kind==='jump'))
    return me
  }
  assert.equal(fight([-50,-20,0]).hp,100)
  const target=fight([]).p.x
  assert.equal(fight([target]).hp,97)
})

test('the compiler and outside data allow a jump only by a press or a release of a known round',()=>{
  for(const [code,reason] of [['on.hold("Space", () => self.jump(a))',/при нажатии или отпускании/],['on.tick(p => self.jump(a))',/при нажатии или отпускании/],
    ['on.tick(p => self.jump(p))',/self\.dash/],['on.release("Space", () => self.jump(b))',/self\.dash/],['on.release("Space", () => self.jump())',/self\.dash/],
    ['on.hit(p => self.jump(a))',/on\.hit/]])
    assert.throws(()=>compile('let a\non.press("Space", () => { a = projectile.create({speed: 300, energy: 9}) })\n'+code),
      e=>e instanceof LabError&&reason.test(e.message),code)
  const good=compile(pearl()),op=good.ops.at(-1)
  assert.deepEqual(op,{event:'release',line:3,op:'jump',handle:'a',key:'Space'})
  assert.deepEqual(readProgram(JSON.parse(JSON.stringify(good))),good)
  for(const bad of [{...op,event:'tick'},{...op,event:'hold'},{...op,handle:'b'},{...op,after:100}])
    assert.equal(typeof readProgram({version:VERSION,ops:[good.ops[0],bad]}),'string',JSON.stringify(bad))
})

test('the bundled teleport works in Lab and is predicted without a jump back over the network',()=>{
  const source=samples.find(([n])=>n==='Телепорт')[1],w=lab(source)
  for(const h of w.heroes)if(h.id)h.dead=1e6
  run(w,40,throwing(25))
  assert.ok(w.heroes[0].p.x>120&&!w.lab.error)
  const wire=v=>JSON.parse(JSON.stringify(v)),MS=1000/HZ,room=new Room(),load={program:compile(source),title:'x'}
  const seat=room.join('A',load,'a'),view=new Remote(seat.id,wire(load)),up=[],down=[]
  room.tick()
  for(const h of room.world.heroes)if(h.id!==seat.id)h.dead=1e7
  const me=room.hero(seat.id)
  me.p=me.prev={x:0,y:40}
  let jumps=0,worst=0,shown=0
  for(let t=1;t<HZ*6;t++){
    view.settle(MS/1000)
    up.push([t+4,wire([view.tick({...idle,dash:t%150>30&&t%150<55,aim:t<200?0:Math.PI})])])
    while(up[0]?.[0]<=t)room.receive(seat,up.shift()[1])
    room.tick()
    jumps+=room.world.effects.filter(e=>e.kind==='jump').length
    if(t%2===0)down.push([t+4,wire(room.snapshot(seat))])
    while(down[0]?.[0]<=t)view.receive(down.shift()[1],t*MS)
    shown+=view.effects(t*MS).filter(e=>e.kind==='jump').length
    if(t>25)worst=Math.max(worst,Math.hypot(view.offset.x,view.offset.y))
  }
  assert.equal(jumps,3)
  assert.equal(shown,3)
  assert.ok(worst<.5,String(worst))
})

test('the raid returns and leaves a charge, the slanted double hits from two sides at once',()=>{
  const code=name=>samples.find(([n])=>n===name)[1]
  const duel=(name,gap)=>{
    const w=createBattle(compile(code(name)))
    w.crates=[];w.gems=[]
    for(const h of w.heroes){h.dead=h.id>1?1e6:0;h.shield=0}
    const [me,foe]=w.heroes
    me.p=me.prev={x:-175,y:40}
    foe.p=foe.prev={x:-175+gap,y:40}
    return {w,me,foe}
  }
  const raid=duel('Налёт',240),aim={cursor:{x:65,y:40},aim:0}
  for(let t=0;t<90;t++){
    step(raid.w,{0:{...idle,...aim,dash:t<72,fire:t>5&&t<9}})
    if(t===40)assert.ok(raid.me.p.x>-30,'the dash went in')
  }
  assert.ok(distance(raid.me.p,{x:-175,y:40})<1,raid.w.codes[0].error)
  // 20 by the shot and the charge of 12 next to the pursuer.
  assert.equal(raid.foe.hp,100-20-12)
  const pair=duel('Косой дубль',350),hits=[]
  for(let t=0;t<90;t++){
    step(pair.w,{0:{...idle,cursor:{x:175,y:40},aim:Math.atan2(40-pair.me.p.y,175-pair.me.p.x),fire:t<22}})
    if(pair.w.effects.some(e=>e.kind==='hit'&&e.id===1))hits.push(t)
  }
  assert.equal(pair.foe.hp,100-44)
  assert.ok(hits.at(-1)-hits[0]<10,hits.join())
  assert.ok(Math.abs(pair.me.p.y-40)>100)
})

test('while Space is held the preview shows what its release does',()=>{
  const w=lab(samples.find(([n])=>n==='Налёт')[1],{x:-145,y:40}),me=w.heroes[0],act=dash=>({...idle,dash,cursor:{x:300,y:40}})
  const first=dashPreview(w.lab.program,me.p,act(true),w.shots,w.lab.spaceDown)
  step(w,{0:act(true)})
  assert.ok(distance(first.end,me.p)<1,'the press is a dash')
  for(let t=0;t<72;t++)step(w,{0:act(true)})
  const back=dashPreview(w.lab.program,me.p,act(true),w.shots,w.lab.spaceDown),{energy}=me
  step(w,{0:act(false)})
  assert.equal(w.lab.error,'')
  assert.ok(distance(back.end,me.p)<1&&Math.abs(energy-me.energy-back.total)<.3)
})

test('the pilot of the bots waits until a jump is allowed',()=>{
  const sniper=compile(samples.find(([n])=>n==='Снайпер')[1])
  for(const name of ['Косой дубль','Телепорт','Налёт']){
    let jumps=0
    for(let i=0;i<8;i++){
      const w=create(undefined,'round')
      w.heroes.length=2;w.gems=[];w.tick=i*71
      w.rivals={0:name,1:'Снайпер'}
      w.codes={0:labState(compile(samples.find(([n])=>n===name)[1])),1:labState(sniper)}
      w.heroes[0].p={x:-100,y:0};w.heroes[1].p={x:100,y:10}
      for(let t=0;t<8*HZ&&!w.heroes.some(h=>h.dead);t++){
        step(w,bots(w,true))
        assert.doesNotMatch(w.codes[0].error,/До прыжка/,name)
        jumps+=w.effects.filter(e=>e.kind==='jump').length
      }
    }
    assert.ok(jumps,name)
  }
})
