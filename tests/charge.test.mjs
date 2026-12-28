import test from 'node:test'
import assert from 'node:assert/strict'
import {HZ,idle,kits,MAX_SHOTS} from '../src/abilities.ts'
import {compile,kind,LabError,samples} from '../src/lab-compiler.ts'
import {actionCost,BODY,CHARGE_REACH,FUSE,GRIP,JUMP_WAIT,jumpWait,readProgram,VERSION} from '../src/lab.ts'
import {R} from '../src/map.ts'
import {Remote} from '../src/remote.ts'
import {Replay} from '../src/replay.ts'
import {Room} from '../src/room.ts'
import {createLab,step} from '../src/world.ts'

const sample=name=>samples.find(([n])=>n===name)[1]
const charged=sample('Заряженный выстрел')
const press='let a\non.press("LMB", () => { a = projectile.create({speed: 80, energy: 20}); a.stop() })'
const setup=(hold,release='a.launch(800)')=>press+'\non.hold("LMB", () => { '+hold+' })\non.release("LMB", () => { '+release+' })'
const lab=source=>createLab(compile(source))
const play=(w,fire=true,more={})=>step(w,{0:{...idle,fire,...more}})
const hold=(w,n)=>{for(let i=0;i<n;i++)play(w)}
const wire=x=>JSON.parse(JSON.stringify(x))

test('holding transfers only whole points at the requested rate, once per step',()=>{
  for(const rate of [5,17,59,60,61,80]){
    const w=lab(setup(`a.charge(${rate}); a.charge(80)`)),me=w.heroes[0]
    play(w)
    for(let i=1;i<=HZ;i++){
      play(w)
      const n=Math.floor(rate*i/HZ),s=w.shots[0]
      assert.equal(s.power,19+n)
      assert.equal(s.radius,BODY)
      assert.equal(me.energy,80+i*.25-n)
      assert.equal(w.lab.spent,20+n)
      assert.equal(w.lab.used,w.lab.spent)
      assert.equal(w.lab.error,'')
    }
  }
  const both=lab(setup('a.charge(80)')+'\non.hold("Space", () => a.charge(60))')
  for(let t=0;t<10;t++)play(both,true,{dash:true})
  assert.equal(both.shots[0].power,28)
  assert.equal(actionCost(both.lab.program,'Space'),1)
})

test('out of reach, wall, full and empty pause only charge and do not bank a backlog',()=>{
  for(const reason of ['далеко','стена','полностью','энергия']){
    const w=lab(setup('a.charge(80); a.turnToward(input.cursor, 180)')),h=w.heroes[0]
    play(w)
    const s=w.shots[0]
    if(reason==='далеко')s.p={x:h.p.x+CHARGE_REACH+.1,y:h.p.y}
    if(reason==='стена'){h.p={x:315,y:-28};s.p={x:375,y:-88}}
    if(reason==='полностью')s.power=100
    if(reason==='энергия')h.energy=.1
    const before=s.power
    play(w,true,{cursor:{x:s.p.x,y:s.p.y+100}})
    assert.match(w.lab.notice,new RegExp(reason))
    assert.equal(w.lab.error,'')
    assert.ok(w.shots[0].aim>0)
    assert.equal(w.shots[0].power,before)
    assert.equal(w.lab.used,20)
    h.p={x:-145,y:40};h.energy=1
    Object.assign(w.shots[0],{p:{x:h.p.x+CHARGE_REACH,y:h.p.y},power:99})
    play(w,true,{cursor:{x:200,y:40}})
    assert.equal(w.shots[0].power,100)
    assert.equal(h.energy,.25)
    assert.equal(w.shots[0].charge,20)
    assert.equal(w.lab.used,21)
  }
  const w=lab(setup('a.charge(80)'))
  hold(w,3)
  w.heroes[0].energy=1.5
  play(w)
  assert.equal(w.shots[0].power,22)
  assert.equal(w.heroes[0].energy,.75)
  hold(w,100)
  assert.ok(w.shots[0].power<=100)
  assert.equal(w.lab.used,w.shots[0].power+1)
})

test('a moving round can draw power only inside the hero radius',()=>{
  const w=lab(setup('a.charge(60)').replace('; a.stop()',''))
  play(w)
  const {x,y}=w.heroes[0].p
  w.shots[0].p={x:x+R,y}
  play(w)
  assert.equal(w.shots[0].power,21)
  play(w)
  assert.equal(w.shots[0].power,21)
  assert.match(w.lab.notice,/далеко/)
})

test('a later failure rolls back the charge, fraction, launch and effects',()=>{
  const w=lab(setup('a.charge(80); a.launch(801); a.split(20, 90)'))
  hold(w,2)
  assert.match(w.lab.error,/осколков/)
  const [s]=w.shots
  assert.equal(s.power,19)
  assert.equal(s.speed,0)
  assert.equal(s.charge,undefined)
  assert.equal(s.stopLife,4*HZ)
  assert.equal(w.lab.used,20)
  assert.equal(w.heroes[0].energy,80.25)
  assert.deepEqual(w.lab.ran,[])
  assert.deepEqual(w.effects,[])
  const poor=lab(charged.replace('energy: 20','energy: 9'))
  play(poor);play(poor,false)
  assert.match(poor.lab.error,/минимум 9/)
  assert.equal(poor.shots[0].power,8)
  assert.equal(poor.shots[0].speed,0)
})

test('launch aims from the shot or follows aim, repeated speed cannot turn or delay a jump',()=>{
  const w=lab(setup('a.launch(601)')),h=w.heroes[0]
  play(w)
  const {x,y}=h.p
  h.p={x:x+50,y}
  play(w,true,{cursor:{x,y:y+100}})
  const s=w.shots[0]
  assert.equal(s.power,12)
  assert.equal(s.aim,Math.PI/2)
  assert.equal(s.speed,601/HZ)
  assert.equal(s.life,4*HZ-2)
  assert.equal(jumpWait(s),JUMP_WAIT-1)
  play(w,true,{cursor:{x:x+200,y}})
  assert.equal(w.shots[0].aim,s.aim)
  assert.equal(w.shots[0].power,s.power)
  assert.equal(jumpWait(w.shots[0]),JUMP_WAIT-2)
  assert.equal(w.effects.length,0)
  play(w,false,{aim:Math.PI})
  assert.equal(w.shots[0].aim,Math.PI)
  assert.equal(w.shots[0].power,4)
  assert.equal(jumpWait(w.shots[0]),JUMP_WAIT-1)
  const late=lab(charged)
  hold(late,4*HZ-1)
  play(late,false)
  assert.equal(late.shots.length,0)
})

test('a real launch restarts the full jump wait, cancelling input never fires',()=>{
  const w=lab(charged+'\non.press("Space", () => self.jump(ball))')
  hold(w,30)
  assert.equal(jumpWait(w.shots[0]),0)
  play(w,false)
  play(w,false,{dash:true})
  assert.match(w.lab.error,/До прыжка/)
  for(let t=2;t<JUMP_WAIT;t++)play(w,false)
  play(w,false,{dash:true})
  assert.equal(w.lab.error,'')
  assert.equal(w.shots.length,0)
  assert.ok(w.effects.some(e=>e.kind==='jump'))
  const cancel=lab(charged)
  hold(cancel,2);play(cancel,false,{cancelHeld:true});play(cancel,false)
  assert.equal(cancel.shots[0].speed,0)
  assert.equal(cancel.shots[0].power,20)
})

test('split and burst consume the charged round and no command revives it',()=>{
  for(const split of [true,false]){
    const w=lab(setup('a.charge(60)',(split?'a.split(4, 60)':'a.burst()')+'; a.launch(900)'))
    hold(w,11);play(w,false)
    assert.ok(w.shots.every(s=>!s.handle&&s.charge===undefined&&s.born===undefined))
    assert.equal(w.shots.reduce((n,s)=>n+s.power,0),split?29:25)
    assert.equal(w.shots.length,split?4:1)
    if(!split)assert.equal(w.shots[0].life,FUSE-1)
  }
  const w=lab(charged)
  play(w)
  while(w.shots.length<MAX_SHOTS)w.shots.push({...w.shots[0],handle:undefined})
  play(w);play(w,false)
  assert.equal(w.shots.length,MAX_SHOTS)
  assert.equal(w.shots[0].power,12)
  assert.equal(w.lab.error,'')
})

test('a relaunched field keeps its strength budget and uses the new speed for steering and push',()=>{
  const w=lab(press.replace('a.stop()', 'a.stop(); a.field(90, "reflect")')+
    '\non.press("Space", () => { a.launch(900); a.push(200, 180); a.turnToward(self, 720) })')
  const [me,foe]=w.heroes
  foe.p={x:me.p.x+100,y:me.p.y}
  play(w)
  const before=foe.p.x
  play(w,true,{dash:true,x:-1})
  const [s]=w.shots
  assert.ok(Math.abs(foe.p.x-before-3*250/900)<1e-6)
  assert.ok(Math.abs(s.aim-GRIP/900/HZ*Math.PI/180)<1e-6)
  assert.equal(s.field.radius,90)
  assert.equal(s.power,5)
  assert.equal(s.speed,15)
  assert.equal(w.lab.error,'')
})

test('bundled shot hits for its remaining energy and the shield can replenish while firing',()=>{
  const w=lab(charged)
  assert.equal(kind(w.lab.program),'direct')
  hold(w,61)
  assert.equal(w.shots[0].power,79)
  for(let i=0;i<30;i++)play(w,false,{cursor:w.heroes[1].p})
  assert.equal(w.heroes[1].hp,29)
  const v=lab(sample('Подпитка щита'))
  assert.equal(kind(v.lab.program),'shield')
  for(let i=0;i<7;i++)play(v,i===6,{dash:true})
  assert.equal(v.shots[0].power,43)
  assert.equal(v.shots[1].power,24)
  assert.equal(v.lab.used,73)
})

test('death freezes charging, a release while dead is spent and replay keeps earlier charges',()=>{
  const w=lab(charged),replay=new Replay()
  for(let i=0;i<4;i++){play(w);replay.feed(w)}
  w.shots.push({...w.shots[0],owner:1,power:100,handle:undefined,born:undefined})
  play(w);replay.feed(w)
  assert.ok(w.heroes[0].dead)
  hold(w,8);play(w,false)
  assert.equal(w.shots[0].power,23)
  assert.equal(w.shots[0].speed,0)
  assert.deepEqual(replay.frames.map(f=>f.shots[0].power),[19,20,21,22,23])
  while(w.heroes[0].dead)play(w,false)
  assert.equal(w.shots[0].speed,0)
})

test('charge, flight and impact repeat exactly',()=>{
  const run=()=>{
    const w=lab(charged.replace('param(60','param(47')),log=[]
    for(let i=0;i<300;i++){
      play(w,i%120<60,{cursor:w.heroes[1].p})
      log.push(structuredClone([w.heroes,w.shots,w.effects,w.lab]))
    }
    return log
  }
  assert.deepEqual(run(),run())
})

test('the owner predicts the same charge and launch across delayed snapshots and repeated packets',()=>{
  const load={program:compile(charged.replace('param(60','param(47')),title:'test'}
  const room=new Room(32)
  room.join('A',{kit:kits[0]},'a')
  const seat=room.join('B',load,'b'),view=new Remote(seat.id,wire(load)),later=[]
  room.tick()
  for(const h of room.world.heroes)if(h.id!==seat.id)h.dead=1e7
  const me=room.hero(seat.id)
  me.p=me.prev={x:-145,y:40}
  view.receive(wire(room.snapshot(seat)),0)
  for(let i=1;i<=75;i++){
    const sent=view.tick({...idle,fire:i<=55,cursor:{x:200,y:40}})
    room.receive(seat,wire([sent,sent]))
    room.tick()
    if(i%2===0)later.push(wire(room.snapshot(seat)))
    if(later.length>2)view.receive(later.shift(),i*1000/HZ)
    const real=room.world.shots.filter(s=>s.owner===seat.id).map(s=>({...s,owner:0}))
    assert.equal(real.length,1)
    assert.deepEqual(wire(view.mini.shots),wire(real),'step '+i)
    assert.equal(view.mini.heroes[0].energy,me.energy)
    assert.deepEqual(view.mini.codes[0],room.world.codes[seat.id])
  }
  assert.equal(view.mini.shots[0].power,19+Math.floor(54*47/HZ)-8)
  assert.equal(view.mini.shots[0].speed,800/HZ)
})

test('editor and wire reject invalid events, arguments, guards and versions',()=>{
  for(const [command,event,issue] of [
    ['charge(80)','press',/on.hold/],['charge(80)','release',/on.hold/],['charge(60)','tick',/on.hold/],
    ['charge(60)','hit',/on.hold/],['charge(4)','hold',/5.*80/],['charge(81)','hold',/5.*80/],
    ['charge()','hold',/темп/],['launch(800, 1)','release',/скорость/],['launch(901)','hold',/80.*900/],
    ['launch(79)','press',/80.*900/],['launch(100)','tick',/on.press/],['launch(100)','hit',/on.press/]
  ]){
    const args=event==='hit'||event==='tick'?'a':'"LMB", ()'
    assert.throws(()=>compile(press+'\non.'+event+'('+args+' => a.'+command+')'),e=>e instanceof LabError&&e.line===3&&issue.test(e.message))
  }
  const program=compile(charged),[made,,charge,launch]=program.ops
  assert.deepEqual(readProgram(wire(program)),program)
  assert.equal(typeof readProgram({...program,version:VERSION-1}),'string')
  for(const op of [charge,launch]){
    const field=op===charge?'rate':'speed'
    for(const invalid of [{event:'tick'},{event:'hit'},{after:1},{near:10},{handle:'x'},{key:'bad'},
      ...[null,undefined,NaN,Infinity,'80',1,80.5,901].map(n=>({[field]:n})),
      ...op===charge?[{event:'release'},{event:'press'},{rate:81}]:[{speed:79}]]){
      assert.equal(typeof readProgram({version:VERSION,ops:[made,{...op,...invalid}]}),'string')
    }
  }
})
