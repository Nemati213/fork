import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,HZ} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {Attempt,better,merge,readMarks,trials} from '../src/trials.ts'
import {jumpWait} from '../src/lab.ts'
import {angle,obstruction,valid} from '../src/map.ts'

const shot=(speed,energy,more='')=>`let a\non.press("LMB", () => { a = projectile.create({speed: ${speed}, energy: ${energy}${more}}) })`
// Plays a trial. act gets the step number and the world, and returns a part of the input.
function play(id,source,act,limit=HZ*40){
  const trial=trials.find(t=>t.id===id),a=new Attempt(trial,compile(source))
  for(let t=0;t<limit&&!a.mark&&!a.lost;t++){
    const me=a.world.heroes[0].p,{at,...rest}=act(t,a.world)
    const cursor=at??{x:me.x+200,y:me.y}
    a.step({...idle,cursor,aim:angle(me,cursor),...rest})
  }
  return a
}
// The second target stands in the middle.
const middle=(t,w)=>({fire:t<3,at:w.heroes[2].p})
const each=(n,from=0)=>t=>({fire:t>=from&&(t-from)%n<3})
const foe=(n,rate,dx=0)=>(t,w)=>({fire:t%rate<3,at:{x:w.heroes[n].p.x+dx,y:w.heroes[n].p.y}})

// Around the right side of the block and back under it.
const round=s=>!s||s.p.x<530&&s.p.y<0?{x:560,y:-60}:s.p.y<70&&s.p.x>460?{x:530,y:140}:{x:418,y:95}

// Every goal has at least two solutions of a different kind.
const solutions={
  behind:[
    // The second press turns the round that has flown past.
    [`let ball
on.press("LMB", () => {
  if (ball.alive) ball.launch(800)
  else ball = projectile.create({ speed: 400, energy: 30 })
})`,(t,w)=>({fire:t<3||t>=58&&t<61,at:t<30?{x:200,y:-60}:w.heroes[1].p})],
    [samples.find(([n])=>n==='Управляемая ракета')[1],(t,w)=>{
      // Above the target, past it and back.
      const s=w.shots[0],onward=!s||Math.cos(s.aim)>0,x=s?.p.x??0
      return {fire:t<400,at:onward&&x<=100?{x:120,y:-100}:onward&&x<=190?{x:230,y:0}:{x:110,y:40}}
    }]
  ],
  store:[
    [`let ball, bolt
on.press("LMB", () => { ball = projectile.create({ speed: 80, energy: 90 }); ball.stop() })
on.hold("LMB", () => { ball.charge(15) })
on.release("LMB", () => { ball.launch(800); bolt = projectile.create({ speed: 800, energy: 45 }) })`,t=>({fire:t<220})],
    [`let slow, bolt
on.press("LMB", () => { slow = projectile.create({ speed: 80, energy: 95 }) })
on.press("Space", () => { bolt = projectile.create({ speed: 900, energy: 45 }) })`,t=>({fire:t<3,dash:t>165})]],
  corner:[
    [samples.find(([n])=>n==='Управляемая ракета')[1],(t,w)=>{
      const s=w.shots[0]
      return {fire:t<400,at:!s||s.p.x<300?{x:300,y:-110}:s.p.x<520?{x:560,y:-110}:{x:585,y:-12}}
    }],
    [shot(300,60)+'\non.tick(p => { if (p.age >= 1150) p.turnToward(p.nearest(320), 400) })',t=>({fire:t<3,at:{x:430,y:-150}})]
  ],
  volley:[
    [`let a, b, c\non.press("LMB", () => {
  a = projectile.create({speed: 500, energy: 10, angle: -28})
  b = projectile.create({speed: 500, energy: 10})
  c = projectile.create({speed: 500, energy: 10, angle: 28})\n})`,middle],
    [`let a\nconst fan = param(56, 30, 120)\non.press("LMB", () => { a = projectile.create({speed: 500, energy: 30}); a.split(3, fan) })`,middle]
  ],
  fire:[
    [`let s\non.press("LMB", () => { s = projectile.create({speed: 80, energy: 40}); s.stop(); s.field(60, "absorb") })`,each(150)],
    [`let s\non.press("LMB", () => { s = projectile.create({speed: 80, energy: 44}); s.stop(); s.field(80, "reflect") })`,each(170)]
  ],
  pull:[
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 300, energy: 60}) })\non.tick(p => { if (p.age >= 480) p.stop(); p.push(220, -200) })`,t=>({fire:t<3})],
    // A push from behind works too.
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 300, energy: 60, angle: -20}) })\non.tick(p => { p.turnToward(input.cursor, 200); if (p.age >= 1620) { p.stop(); p.push(220, 200) } })`,
      (t,w)=>({fire:t<3,at:w.shots[0]?.p.x>150?{x:250,y:40}:{x:180,y:-70}})]
  ],
  ambush:[
    [`let m\non.press("LMB", () => { m = projectile.create({speed: 300, energy: 40}) })\non.tick(p => { if (p.age >= 1250) { p.stop(); if (p.near(105)) p.burst() } })`,t=>({fire:t<3,at:{x:500,y:150}})],
    [`let d\non.press("LMB", () => { d = projectile.create({speed: 250, energy: 70}) })\non.tick(p => { if (p.age >= 1200) { p.stop(); p.turnToward(p.nearest(300), 300) } if (p.age >= 2200) p.shoot(6, 250) })`,t=>({fire:t<3,at:{x:460,y:140}})]
  ],
  runner:[
    [shot(420,20)+'\non.tick(p => p.turnToward(p.nearest(260), 500))',foe(1,50)],
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 600, energy: 22}); a.split(11, 80) })`,foe(1,40)]
  ],
  thrift:[
    [shot(540,17)+'\non.hit(p => p.poison(16))',each(100)],
    [`let a, b\non.press("LMB", () => { a = projectile.create({speed: 540, energy: 41}) })\non.press("Space", () => { b = projectile.create({speed: 540, energy: 40}) })\non.hit("LMB", p => p.poison(40))`,
      t=>({fire:t<3,dash:t>=260&&t<263})]
  ],
  guard:[
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 200, energy: 45}) })\non.tick(p => { if (p.age >= 500) p.stop(); p.push(220, 200) })`,(t,w)=>({fire:t%210<3,at:w.heroes[2].p})],
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 600, energy: 30}) })\non.hit(p => p.slow(60, 2000))\non.press("Space", () => { a = projectile.create({speed: 200, energy: 50}); a.stop() })\non.tick("Space", p => p.push(200, 160))`,
      (t,w)=>({fire:t%240>=200&&t%240<203,dash:t%240<3,at:w.heroes[2].p})]
  ],
  sync:[
    [`let a, b, c\non.press("LMB", () => {
  a = projectile.create({speed: 234, energy: 10, angle: -35})
  b = projectile.create({speed: 664, energy: 10})
  c = projectile.create({speed: 474, energy: 10, angle: 35})\n})`,middle],
    [`let a, b, c\nconst near = param(282, 80, 900)\nconst far = param(800, 80, 900)\non.press("LMB", () => {
  a = projectile.create({speed: near, energy: 9, angle: -35})
  b = projectile.create({speed: far, energy: 9})
  c = projectile.create({speed: 570, energy: 9, angle: 35})\n})`,middle]
  ],
  through:[
    [`let a\non.press("Space", () => { a = projectile.create({speed: 200, energy: 20}) })\non.hold("Space", () => a.turnToward(input.cursor, 720))\non.release("Space", () => self.jump(a))`,
      (t,w)=>({dash:!(w.shots[0]?.p.y>60&&w.shots[0].p.x<450),at:round(w.shots[0])})],
    // One click, then the round follows the cursor by itself and waits behind the wall.
    [`let a\non.press("LMB", () => { a = projectile.create({speed: 200, energy: 30}) })\non.tick(p => { p.turnToward(input.cursor, 720); if (p.age >= 2100) p.stop() })\non.press("Space", () => self.jump(a))`,
      (t,w)=>({fire:t<3,at:round(w.shots[0]),dash:!!w.shots[0]&&!w.shots[0].speed&&!jumpWait(w.shots[0])})]
  ]
}

test('every trial stands on free ground and fits the screen',()=>{
  assert.equal(new Set(trials.map(t=>t.id)).size,trials.length)
  for(const {id,start,foes,ring,total,goal,hint} of trials){
    for(const p of [start,...Object.values(foes)])assert.ok(valid(p),id)
    for(const p of [...Object.values(foes),...(ring?[ring]:[])]){
      const x=p.x-start.x,y=p.y-start.y
      assert.ok(x>-200&&x<500&&Math.abs(y)<230,id)
    }
    assert.ok(total>0&&goal.length<130&&hint.length<170,id)
  }
  const {start,foes}=trials[0]
  assert.ok(obstruction(start,foes[1],0)<1,'the wall hides the target')
})

test('every goal can be reached in two different ways',()=>{
  for(const {id} of trials){
    assert.equal(solutions[id].length,2,id)
    solutions[id].forEach(([source,act],i)=>{
      const a=play(id,source,act)
      assert.ok(a.mark,id+' '+i+': '+(a.lost||a.status+' '+a.world.lab.error))
      assert.equal(a.mark.ops,compile(source).ops.length)
      assert.ok(a.mark.energy>0&&a.mark.energy<400,id)
    })
  }
})

test('a plain straight shot solves nothing',()=>{
  const aims=[0,-33,33,-41,30,17]
  for(const trial of trials){
    for(const deg of aims){
      const foeId=Number(Object.keys(trial.foes)[0])
      const a=play(trial.id,shot(540,20),(t,w)=>{
        const me=w.heroes[0].p,r=deg*Math.PI/180
        return {fire:t%20<3,at:deg===17?w.heroes[foeId]?.p??me:{x:me.x+300*Math.cos(r),y:me.y+300*Math.sin(r)}}
      },HZ*14)
      assert.ok(!a.mark,trial.id+' '+deg)
    }
  }
})

test('a failure is explained, waiting trials start with the first press, the mark counts all energy',()=>{
  const wait=play('fire',shot(540,20),()=>({}),HZ*20)
  assert.equal(wait.lost,'');assert.equal(wait.progress,0);assert.equal(wait.world.heroes[0].hp,100)
  assert.equal(play('fire',shot(540,20),each(60)).lost,'Вас задело')
  assert.equal(play('guard',shot(80,1),t=>({fire:t<3})).lost,'Бот вошёл в круг')
  assert.match(play('thrift',shot(540,20),each(30)).lost,/больше 90/)
  assert.equal(play('volley','on.press("Space", () => { self.dash("aim", 120) })',()=>({dash:true})).lost,'Герой сошёл с места')
  // Two rounds of 10 before the volley count as well.
  const [source,act]=solutions.volley[0]
  const a=play('volley',source+'\non.press("Space", () => { a = projectile.create({speed: 80, energy: 10, angle: 180}) })',(t,w)=>t<60?{dash:t%30<3}:act(t-60,w))
  assert.equal(a.mark.energy,50)
  assert.equal(a.lost,'')
})

test('a slow straight shot is not an ambush and one volley is one hit',()=>{
  // Both were found by a player who had only the description of the language.
  for(let speed=80;speed<=300;speed+=10)
    assert.ok(!play('ambush',shot(speed,30),foe(2,1e4),HZ*6).mark,String(speed))
  const fan=play('runner',`let a\non.press("LMB", () => { a = projectile.create({speed: 900, energy: 40}); a.split(16, 60) })`,foe(1,1e4),HZ*3)
  assert.equal(fan.progress,1)
})

test('a round that lies behind the target does not turn a shot from the front',()=>{
  const trial=trials.find(t=>t.id==='behind'),a=new Attempt(trial,compile(shot(540,20)))
  let hits=0
  for(let t=0;t<120;t++){
    if(t===5)a.world.shots.push({...a.world.shots[0],p:{x:165,y:40},prev:{x:165,y:40},speed:0,handle:undefined})
    a.step({...idle,fire:t<3,cursor:{x:300,y:40}})
    hits+=a.world.effects.filter(e=>e.kind==='hit').length
  }
  assert.equal(hits,1)
  assert.ok(!a.mark&&a.world.shots.length===1)
})

test('poison drops are not hits and attempts repeat exactly',()=>{
  const drops=play('runner',shot(540,41)+'\non.tick(p => p.turnToward(p.nearest(320), 720))\non.hit(p => p.poison(40))',(t,w)=>({fire:t<3,at:w.heroes[1].p}),HZ*8)
  assert.equal(drops.progress,1)
  const twice=[0,1].map(()=>{
    const [source,act]=solutions.runner[0],a=play('runner',source,act)
    return [a.run.ticks,a.mark,a.world.heroes.map(h=>[h.p,h.hp])]
  })
  assert.deepEqual(twice[0],twice[1])
})

test('a late jump fails and the counter of energy tells the truth',()=>{
  const [source]=solutions.through[1]
  let left=0
  const late=play('through',source,(t,w)=>{
    const s=w.shots[0],ready=!!s&&!s.speed
    if(ready)left++
    // Leaves the place first and jumps 31 steps later.
    return {fire:t<3,at:round(s),x:ready?1:0,dash:left>32}
  })
  assert.match(late.lost,/больше половины секунды/)
  const all=play('thrift',shot(540,90),t=>({fire:t<3}),90)
  assert.equal(all.status,'90 энергии из 90')
  assert.ok(!all.mark&&!all.lost)
})

test('marks keep the best of two numbers and survive bad data',()=>{
  assert.deepEqual(merge({corner:{ops:5,energy:50},pull:{ops:1,energy:9}},{corner:{ops:3,energy:60},sync:{ops:2,energy:2}}),
    {corner:{ops:3,energy:50},pull:{ops:1,energy:9},sync:{ops:2,energy:2}})
  assert.deepEqual(better(undefined,{ops:5,energy:40}),{ops:5,energy:40})
  assert.deepEqual(better({ops:5,energy:40},{ops:3,energy:60}),{ops:3,energy:40})
  assert.deepEqual(readMarks('{"corner":{"ops":3,"energy":40},"volley":{"ops":0,"energy":1},"else":{"ops":1,"energy":1}}'),{corner:{ops:3,energy:40}})
  for(const raw of [null,'','null','[]','{','{"corner":null}','5'])assert.deepEqual(readMarks(raw),{})
})
