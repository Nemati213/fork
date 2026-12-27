import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,MAX_SHOTS} from '../src/abilities.ts'
import {compile,samples,LabError} from '../src/lab-compiler.ts'
import {create,createLab,labState,step} from '../src/world.ts'

const source=name=>samples.find(([label])=>label===name)[1]
const mirror=source('Зеркальный щит'),barrier=source('Защитный барьер')
const drone=source('Дрон-стрелок'),interceptor=source('Перехватчик')
const fire=(w,aim=0)=>step(w,{0:{...idle,fire:true,aim}})
function enemy(x,y,opts={}){
  return {owner:2,p:{x,y},life:44,power:14,aim:Math.PI,speed:10,radius:7,
    turn:0,blast:false,split:false,bounces:0,...opts}
}
function defense(code=mirror){
  const w=createLab(compile(code))
  fire(w)
  return w
}

test('bot fire is optional, uses a paid shot and cannot activate in the editor program',()=>{
  const quiet=createLab(compile(mirror)),armed=createLab(compile(mirror),true)
  for(const w of [quiet,armed])for(let i=0;i<60;i++)step(w,{})
  assert.equal(quiet.heroes[0].hp,100)
  assert.equal(armed.heroes[0].hp,86)
  assert.ok(armed.heroes[2].energy<100)
  assert.throws(()=>compile(mirror.replace('shield.stop()','bot.fire()')),LabError)
})

test('reflection spends field energy once, transfers credit and uses only remaining travel',()=>{
  const w=defense()
  assert.equal(w.shots[0].power,54)
  w.shots.push(enemy(-43,40))
  step(w,{})
  const [field,returning]=w.shots
  assert.equal(field.power,38)
  assert.equal(w.lab.blocked,14)
  assert.equal(returning.owner,0)
  assert.equal(returning.life,43)
  assert.ok(Math.abs(returning.p.x+43)<.001)
  assert.equal(returning.power,14)
  for(let i=0;i<24;i++)step(w,{})
  assert.equal(w.heroes[1].hp,86)
  assert.equal(w.heroes[0].hp,100)
  assert.equal(w.lab.blocked,14)
})

test('an underpowered field and full quota let shots through without partial payment',()=>{
  for(const full of [true,false]){
    const w=defense(full?mirror:mirror.replace('60','15'))
    if(full)while(w.shots.length<MAX_SHOTS)w.shots.push({...enemy(-300,10),owner:0,speed:0})
    const before=w.shots[0].power
    w.shots.push(enemy(-43,40,{speed:85}))
    step(w,{})
    assert.equal(w.shots[0].power,before)
    assert.equal(w.lab.blocked,0)
    assert.equal(w.heroes[0].hp,86)
    assert.match(w.lab.error,full?/Строка 8.*места/:/Строка 8.*энергии/)
  }
})

test('two incoming shots share field energy in contact time order',()=>{
  const w=defense(mirror.replace('60','22'))
  w.shots.push(enemy(-41,40),enemy(-47,40))
  step(w,{})
  assert.equal(w.lab.blocked,14)
  assert.equal(w.shots.length,2)
  assert.deepEqual(w.shots.map(s=>s.owner),[2,0])
  assert.equal(w.shots[0].p.x,-51)
  assert.ok(Math.abs(w.shots[1].p.x+39)<.001)
})

test('moving field catches a fast crossing, but never through a wall or after a body hit',()=>{
  const w=defense(barrier)
  w.shots[0].p={x:0,y:40}
  w.shots[0].speed=100
  w.shots.push(enemy(150,40,{speed:100}))
  fire(w)
  assert.equal(w.lab.blocked,14)
  assert.equal(w.shots.length,1)
  for(const [center,origin] of [[{x:100,y:-200},{x:220,y:-200}],[{x:-235,y:40},{x:-65,y:40}]]){
    const blocked=defense()
    blocked.shots[0].p=center
    blocked.shots.push(enemy(origin.x,origin.y,{speed:190}))
    step(blocked,{})
    assert.equal(blocked.lab.blocked,0)
    assert.equal(blocked.shots.length,1)
  }
})

test('drone ammunition is finite, detached and cannot retrigger the program',()=>{
  const w=defense(drone)
  const ticks=[]
  for(let i=1;i<240;i++){
    step(w,{})
    if(w.effects.some(e=>e.kind==='shot'))ticks.push(i)
    for(const s of w.shots)if(s.radius===5)assert.equal(s.born,undefined)
    assert.ok(w.shots.reduce((sum,s)=>sum+s.power,0)<=75)
  }
  assert.deepEqual(ticks,[30,72,114,156,198])
  assert.equal(w.lab.error,'')
})

test('incoming sensor sees enemy rounds only, overlapping shields cannot count a return twice',()=>{
  const w=defense(interceptor)
  assert.equal(w.shots[0].sensor.target,undefined)
  w.shots.push(enemy(-100,190))
  step(w,{})
  assert.deepEqual(w.shots[0].sensor.target,{x:-100,y:190})
  assert.ok(w.shots[0].aim>0)
  const two=defense(mirror.replace('60','40'))
  step(two,{})
  fire(two)
  two.shots.push(enemy(-43,40))
  step(two,{})
  assert.equal(two.lab.blocked,14)
  assert.equal(two.shots.filter(s=>s.field).reduce((sum,s)=>sum+s.power,0),52)
})

test('invalid actions have source lines and a rejected volley cannot spend object energy',()=>{
  for(const code of [mirror.replace('reflect','destroy'),mirror.replace('90','111'),
    drone.replace('700','100'),drone.replace('8,','50,'),interceptor.replace('320','321')])
    assert.throws(()=>compile(code),e=>e instanceof LabError&&e.line>1)
  const w=defense(drone.replace('75','7'))
  for(let i=0;i<30;i++)step(w,{})
  assert.equal(w.shots.length,1)
  assert.equal(w.shots[0].power,7)
  assert.equal(w.shots[0].speed,250/60)
  assert.match(w.lab.error,/Строка 13.*энергии/)
})

test('armed replays are deterministic with all four defensive and drone examples',()=>{
  for(const code of [mirror,barrier,interceptor,drone]){
    const a=createLab(compile(code),true),b=createLab(compile(code),true)
    for(let i=0;i<600;i++){
      b.heroes.reverse()
      for(const w of [a,b])step(w,{0:{...idle,aim:.6,fire:i%260<12}})
      assert.deepEqual(a,b)
      assert.ok(a.shots.filter(s=>!s.owner).length<=MAX_SHOTS)
    }
    if(code!==drone)assert.ok(a.lab.blocked>0)
  }
})

test('a shield covers less at speed and opens again after a stop',()=>{
  // The round passes 60 units beside the center of a field with radius 90.
  const blocked=(speed,side)=>{
    const w=defense()
    w.shots[0].p={x:-145,y:-60}
    w.shots[0].speed=speed/60
    w.shots.push(enemy(-145,-60+side,{speed:10}))
    step(w,{})
    return w.lab.blocked>0
  }
  assert.equal(blocked(0,60),true)
  assert.equal(blocked(250,60),true)
  assert.equal(blocked(900,60),false)
  // 90 * 250 / 900 = 25 and the round itself is 7 wide.
  assert.equal(blocked(900,20),true)
})

test('a full room of shields in one point does not stop the host',()=>{
  const w={...create(undefined,'free',32),codes:{}},program=compile(mirror)
  w.crates=[];w.gems=[]
  for(const h of w.heroes){
    h.p=h.prev={x:0,y:40}
    h.shield=5
    w.codes[h.id]=labState(program)
    for(let i=0;i<MAX_SHOTS;i++)w.shots.push(enemy((i*7+h.id)%13,40+(i*5+h.id)%11,{owner:h.id,aim:i,life:100,radius:9,
      ...(i<8?{power:100,speed:0,field:{radius:110,mode:i%2?'reflect':'absorb',line:1}}:{power:1,speed:5})}))
  }
  // Processor time, or a busy computer would fail this.
  const start=process.cpuUsage()
  step(w,{})
  const {user,system}=process.cpuUsage(start),ms=(user+system)/1000
  assert.ok(w.effects.filter(e=>e.kind==='block').length>500)
  // It took more than ten seconds with a sorted list and takes about half a second now.
  assert.ok(ms<8000,Math.round(ms)+' ms')
})
