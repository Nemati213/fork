import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {idle,examples,MAX_SHOTS,HZ} from '../src/abilities.ts'
import {bots,create,createBattle,createLab,labState,step} from '../src/world.ts'
import {SHOT_LIFE} from '../src/flight.ts'
import {X} from '../src/map.ts'

const source=name=>samples.find(([label])=>label===name)[1]
const battle=(name='Управляемая ракета')=>createBattle(compile(source(name)))
const press={...idle,fire:true,cursor:{x:900,y:0}}
// Leave one enemy next to the player in open ground.
function duel(w){
  for(const h of w.heroes)if(h.id>1)h.dead=1e6
  w.heroes[0].p=w.heroes[0].prev={x:-145,y:40}
  w.heroes[1].p=w.heroes[1].prev={x:205,y:40}
  w.crates=[]
  return w
}

test('a program replaces the kit in the arena, scores there and leaves bots untouched',()=>{
  const w=duel(battle())
  step(w,{0:press})
  assert.equal(w.shots.length,1)
  assert.equal(w.shots[0].power,40)
  assert.equal(w.heroes[0].energy,60)
  w.heroes[1].hp=30
  for(let i=0;i<120&&!w.heroes[0].kills;i++)step(w,{0:{...press,cursor:w.heroes[1].p}})
  assert.equal(w.heroes[0].kills,1)
  assert.equal(w.heroes[0].score,100)
  // A bot fires with its own kit, not with the program.
  step(w,{1:{...idle,fire:true}})
  w.heroes[1].dead=0;w.heroes[1].hp=100;w.heroes[1].shield=0
  step(w,{1:{...idle,fire:true}})
  assert.equal(w.shots.filter(s=>s.owner===1).length,w.heroes[1].kit.count)
  assert.ok(w.shots.filter(s=>s.owner===1).every(s=>s.born===undefined))
})

test('respawn protection ends with the first shot of the hero or of an old drone',()=>{
  const w=duel(battle())
  w.heroes[0].shield=90
  step(w,{0:idle})
  assert.equal(w.heroes[0].shield,89)
  step(w,{0:press})
  assert.equal(w.heroes[0].shield,0)
  const d=duel(battle('Дрон-стрелок'))
  step(d,{0:press})
  for(let i=0;i<28;i++)step(d,{})
  d.heroes[0].shield=90
  for(let i=0;i<6;i++)step(d,{})
  assert.ok(d.shots.some(s=>s.radius===5))
  assert.equal(d.heroes[0].shield,0)
})

test('death keeps the match, drops held input and lets the program work after respawn',()=>{
  const w=duel(battle())
  step(w,{0:press})
  w.heroes[0].dead=5;w.shots=[]
  for(let i=0;i<4;i++)step(w,{0:press})
  assert.equal(w.shots.length,0)
  for(let i=0;i<3;i++)step(w,{0:idle})
  assert.equal(w.heroes[0].dead,0)
  step(w,{0:press})
  assert.equal(w.shots.filter(s=>!s.owner).length,1)
})

function shieldAt(x,y){
  const w=createLab(compile(source('Зеркальный щит')))
  step(w,{0:{...idle,fire:true}})
  w.shots[0].p={x,y}
  return w
}
const round=(x,y,opts={})=>({owner:2,p:{x,y},life:SHOT_LIFE,power:14,aim:Math.PI,speed:10,radius:7,
  turn:0,blast:false,split:false,bounces:0,...opts})

test('a shield meets a round after its bounce inside one step and keeps the unused bounces',()=>{
  // Wall face at x=345. The round flies right, bounces and enters the field from the wall side.
  const w=shieldAt(200,0)
  w.shots.push(round(325,0,{aim:0,speed:60,bounces:2}))
  step(w,{})
  assert.equal(w.lab.blocked,14)
  const back=w.shots.find(s=>s.power===14)
  assert.equal(back.owner,0)
  assert.equal(back.bounces,1)
  assert.ok(back.p.x>297&&back.p.x<338,'x='+back.p.x)
  // Before the bounce the shield is out of reach, a round without bounces dies on the wall.
  const plain=shieldAt(200,0)
  plain.shots.push(round(325,0,{aim:0,speed:60}))
  step(plain,{})
  assert.equal(plain.lab.blocked,0)
  assert.equal(plain.shots.length,1)
})

test('a curved round is reflected by its real course and curves on afterwards',()=>{
  const turn=.05,w=shieldAt(0,40)
  // The course of this step is aim+turn, straight at the centre of the field.
  w.shots.push(round(102,40,{aim:Math.PI-turn,turn}))
  step(w,{})
  assert.equal(w.lab.blocked,14)
  const s=w.shots.find(b=>b.power===14)
  assert.ok(Math.abs(Math.sin(s.aim))<1e-9&&Math.cos(s.aim)>0)
  step(w,{})
  assert.ok(Math.abs(s.aim-Math.round((s.aim-turn)/(2*Math.PI))*2*Math.PI-turn)<1e-9)
})

test('a crate stops a round before the field behind it',()=>{
  const w=duel(battle('Зеркальный щит'))
  step(w,{0:press})
  const field=w.shots[0]
  field.p={x:0,y:40}
  w.crates=[{x:125,y:40,hp:30,wait:0}]
  w.shots.push({...round(170,40,{speed:60}),owner:1})
  step(w,{})
  assert.equal(w.codes[0].blocked,0)
  assert.ok(w.crates[0].hp<30)
})

test('battles with every program replay exactly, respect quotas and the usual arena is unchanged',()=>{
  for(const [name,code] of samples){
    const a=createBattle(compile(code)),b=createBattle(compile(code))
    for(let i=0;i<HZ*12;i++){
      const me=a.heroes[0].p
      const input={...idle,x:Math.cos(i/90),y:Math.sin(i/70),aim:i/40,fire:i%50<25,dash:i%90<4,
        cursor:{x:me.x+300*Math.cos(i/40),y:me.y+300*Math.sin(i/40)}}
      step(a,{...bots(a),0:input})
      if(i%7===0)b.heroes.reverse()
      step(b,{...bots(b),0:input})
      const mine=a.shots.filter(s=>!s.owner)
      assert.ok(mine.length<=MAX_SHOTS,name)
      assert.ok(a.heroes.every(h=>h.energy>=0&&h.energy<=100&&h.hp>=0),name)
    }
    assert.deepEqual(a,b,name)
  }
  const plain=create(examples[3])
  for(let i=0;i<60;i++)step(plain,bots(plain))
  assert.equal('codes' in plain,false)
})

test('fast rounds turn wide, slow samples keep their requested rate',()=>{
  const turned=(speed,rate)=>{
    const w=createLab(compile(`let r\non.press("LMB", () => { r = projectile.create({speed: ${speed}, energy: 40}) })\non.hold("LMB", () => { r.turnToward(input.cursor, ${rate}) })`))
    const input={...idle,fire:true,cursor:{x:-145,y:900}}
    step(w,{0:input});step(w,{0:input})
    return w.shots[0].aim*180/Math.PI*HZ
  }
  assert.ok(Math.abs(turned(210,240)-240)<1e-6)
  assert.ok(Math.abs(turned(180,300)-300)<1e-6)
  assert.ok(Math.abs(turned(180,540)-60000/180)<1e-6)
  assert.ok(Math.abs(turned(900,720)-60000/900)<1e-6)
  assert.ok(Math.abs(turned(900,60)-60)<1e-6)
})

test('two programs fight each other, a returned object leaves its author without control',()=>{
  const w=duel(battle('Зеркальный щит'))
  w.codes[1]=labState(compile(source('Управляемая ракета')))
  const shield={...idle,fire:true,cursor:{x:205,y:40}},rocket={...idle,fire:true,aim:Math.PI,cursor:{x:-145,y:40}}
  step(w,{0:shield,1:rocket})
  assert.deepEqual(w.shots.map(s=>[s.owner,s.handle]),[[0,'shield'],[1,'rocket']])
  assert.equal(w.heroes[1].energy,60)
  let turned
  for(let i=0;i<120&&!turned;i++){
    step(w,{0:shield,1:rocket})
    turned=w.shots.find(s=>s.owner===0&&!s.field)
  }
  assert.equal(turned.power,40)
  assert.deepEqual(['handle','born','originKey'].filter(k=>k in turned),[])
  assert.equal(w.codes[0].blocked,40)
  // The author releases the button, but the rocket is no longer theirs to split.
  step(w,{0:shield,1:{...rocket,fire:false}})
  assert.equal(w.shots.length,2)
  for(let i=0;i<120;i++)step(w,{0:shield})
  assert.equal(w.heroes[1].hp,60)
  assert.equal(w.heroes[0].hp,100)
})

test('every seat plays the same: one program gives one result for any hero id',()=>{
  const runs=[0,5].map(id=>{
    const w=createBattle(compile(source('Рывок и мина')))
    if(id){w.codes[id]=w.codes[0];delete w.codes[0]}
    for(const h of w.heroes)if(h.id!==id)h.dead=1e6
    const me=w.heroes[id]
    me.p=me.prev={x:-145,y:40};w.crates=[];w.gems=[]
    const log=[]
    for(let i=0;i<240;i++){
      step(w,{[id]:{...idle,x:Math.cos(i/30),y:Math.sin(i/30),aim:i/20,fire:i%40<3,dash:i%100<3}})
      log.push([me.p.x,me.p.y,me.energy,w.shots.map(s=>[s.p.x,s.p.y,s.power])])
    }
    return log
  })
  assert.deepEqual(runs[0],runs[1])
})

test('repeated turns share the limit of one step',()=>{
  const turned=(body,speed=900)=>{
    const w=duel(createBattle(compile(`let r
on.press("LMB", () => { r = projectile.create({speed: ${speed}, energy: 90}) })
on.hold("LMB", () => { r.turnToward(input.cursor, 720) })
on.tick(p => { ${body} })`)))
    const cursor={x:-145,y:-900}
    step(w,{0:{...press,cursor}})
    const before=w.shots[0].aim
    step(w,{0:{...press,cursor}})
    return Math.abs(w.shots[0].aim-before)*180/Math.PI*HZ
  }
  // The hold and every tick command ask for the same shot.
  assert.ok(turned('p.turnToward(self, 720);'.repeat(14))<=60000/900+1e-6)
  assert.ok(turned('p.turnToward(self, 1)',100)<=720+1e-6)
})

test('a mine reacts to a dash in the same way for every hero number',()=>{
  const mine=`let m
on.press("LMB", () => { m = projectile.create({speed: 80, energy: 40}) })
on.tick(p => { if (p.near(250)) p.burst() })`
  const away='on.press("Space", () => { self.dash("aim", 200) })'
  const run=(author,runner)=>{
    const w=duel(battle())
    w.codes={[author]:labState(compile(mine)),[runner]:labState(compile(away))}
    const put=(id,x)=>{const h=w.heroes.find(h=>h.id===id);h.p=h.prev={x,y:40};h.shield=0;h.dead=0}
    put(author,-100);put(runner,100)
    step(w,{[author]:press,[runner]:{...idle,dash:true}})
    return [w.shots.length,w.effects.filter(e=>e.kind==='blast').length]
  }
  assert.deepEqual(run(0,1),run(1,0))
})

test('a reflected round leaves its old path, fields behind it stay untouched',()=>{
  const w=duel(battle())
  for(const [id,x] of [[0,-600],[1,600],[2,900]]){
    const h=w.heroes[id]
    h.p=h.prev={x,y:700};h.dead=0;h.shield=0
  }
  const code=compile(source('Зеркальный щит'))
  w.codes={0:labState(code),1:labState(code)}
  const field=(owner,y,mode)=>({owner,p:{x:0,y},aim:0,speed:0,radius:9,power:50,life:200,turn:0,bounces:0,split:false,blast:false,
    field:{radius:50,mode,line:1}})
  const round={owner:2,p:{x:-52,y:36},aim:0,speed:15,radius:9,power:10,life:40,turn:0,bounces:0,split:false,blast:false}
  w.shots=[field(0,0,'reflect'),field(1,80,'absorb'),round]
  step(w,{})
  assert.deepEqual(w.shots.map(s=>[s.owner,s.power]),[[0,38],[1,50],[0,10]])
  assert.ok(w.shots[2].p.x<-45&&w.shots[2].p.y>40)
})

const still=(owner,p,more={})=>({owner,p,aim:0,speed:0,radius:9,power:96,life:200,turn:0,bounces:0,split:false,blast:false,...more})
const mirrors=(ids,field)=>{
  const w=duel(battle()),code=compile(source('Зеркальный щит'))
  for(const h of w.heroes){h.dead=1e6;h.p=h.prev={x:-600,y:700}}
  w.codes=Object.fromEntries(ids.map(id=>[id,labState(code)]))
  return w
}

test('a round between two touching mirrors does not drain them',()=>{
  const w=mirrors([0,1])
  const field={radius:40,mode:'reflect',line:1}
  w.shots=[still(0,{x:-45,y:0},{field}),still(1,{x:45,y:0},{field:{...field}}),still(2,{x:-20,y:0},{speed:15,power:1,radius:5})]
  for(let i=0;i<60;i++)step(w,{})
  const left=w.shots.filter(s=>s.field).map(s=>s.power)
  assert.equal(left.length,2)
  assert.ok(left.every(p=>p>=86),left.join())
})

test('a bounce right at the edge of a shield does not open it',()=>{
  for(const gap of [0,.01]){
    const w=mirrors([0]),x=X-9-gap
    // At the very wall the first leg of the bounce has no length.
    Object.assign(w.heroes[0],{dead:0,p:{x:x-47,y:0},prev:{x:x-47,y:0},shield:0})
    w.shots=[still(0,{x:x-47,y:0},{power:60,field:{radius:36,mode:'absorb',line:1}}),still(1,{x,y:0},{speed:15,power:10,bounces:1})]
    for(let i=0;i<3;i++)step(w,{})
    assert.equal(w.heroes[0].hp,100,String(gap))
    assert.equal(w.codes[0].blocked,10)
  }
})

test('hundreds of overlapping fields stay within a moment',()=>{
  const ids=[...Array(13).keys()],w=mirrors(ids)
  // Every hero fills the quotas: 8 fields and 28 more rounds.
  w.shots=ids.flatMap(id=>Array.from({length:MAX_SHOTS},(_,n)=>still(id,{x:n%3,y:0},{power:2,radius:9,
    ...(n<8&&{field:{radius:16,mode:n%2?'absorb':'reflect',line:1}})})))
  const start=performance.now()
  step(w,{})
  const time=performance.now()-start
  console.log('104 поля и 364 снаряда в одной точке:',time.toFixed(0),'мс')
  assert.ok(time<500,String(time))
})

test('the fourth mirror swallows a round and frees its place at once',()=>{
  const w=mirrors([0,1]),mirror={field:{radius:40,mode:'reflect',line:1}}
  // Hero 0 fills all 36 places, one of them with a round that has met three mirrors.
  w.shots=[still(0,{x:-300,y:0},{...mirror}),still(1,{x:300,y:0},{field:{...mirror.field}}),still(0,{x:250,y:0},{speed:15,power:5,echo:3}),
    ...Array.from({length:MAX_SHOTS-2},(_,i)=>still(0,{x:-600,y:-300+i},{power:1})),
    still(1,{x:-250,y:0},{speed:9,aim:Math.PI,power:5,radius:5})]
  step(w,{})
  assert.equal(w.codes[0].error,'')
  assert.equal(w.shots.filter(s=>s.owner===0).length,MAX_SHOTS)
  assert.equal(w.codes[0].blocked,5)
  assert.equal(w.codes[1].blocked,5)
})
