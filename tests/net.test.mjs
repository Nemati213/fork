import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,kits,examples,HZ,MAX_SHOTS} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {distance} from '../src/map.ts'
import {readInput,readLoadout,Room,SEATS,HOLD_SEAT,MAX_QUEUE} from '../src/room.ts'
import {Remote} from '../src/remote.ts'
import {VERSION} from '../src/lab.ts'

const MS=1000/HZ,kit=examples[0]
const program=name=>({program:compile(samples.find(([n])=>n===name)[1]),title:name})
const wire=v=>JSON.parse(JSON.stringify(v))
// A deterministic stand-in for random delay.
const noise=n=>{const x=Math.sin(n*12.9898)*43758.5453;return x-Math.floor(x)}

// One room and several players on a virtual clock. Messages keep their order, as in TCP.
function network(players,{rtt=0,jitter=0}={}){
  const room=new Room(),links=players.map((p,i)=>{
    const seat=room.join('П'+i,p.loadout,'token'+i),remote=new Remote(seat.id,wire(p.loadout))
    remote.players=wire(room.players())
    return {seat,remote,play:p.play,up:[],down:[],lastUp:0,lastDown:0,count:0,cut:false,log:[]}
  })
  let n=0
  const delay=l=>rtt/2+jitter*noise(++n+l.count++)
  function frame(tick){
    const now=tick*MS
    for(const l of links){
      if(l.cut)continue
      l.remote.settle(MS/1000)
      const input=l.remote.tick(l.play(tick,l))
      l.lastUp=Math.max(l.lastUp,now+delay(l))
      l.up.push({at:l.lastUp,data:wire([input])})
      l.log.push({...l.remote.mini.heroes[0].p,seq:input.seq})
    }
    for(const l of links)while(l.up[0]?.at<=now){
      const {data,equip}=l.up.shift()
      if(equip)room.equip(l.seat,equip);else room.receive(l.seat,data)
    }
    room.tick()
    if(tick%2===0)for(const l of links){
      if(l.cut)continue
      l.lastDown=Math.max(l.lastDown,now+delay(l))
      l.down.push({at:l.lastDown,data:wire(room.snapshot(l.seat))})
    }
    for(const l of links)while(l.down[0]?.at<=now&&!l.cut)l.remote.receive(l.down.shift().data,now)
  }
  return {room,links,frame,run(from,to){for(let t=from;t<to;t++)frame(t)}}
}
const quiet=room=>{for(const h of room.world.heroes)if(!room.seats.has(h.id))h.dead=1e7}
const wander=(t)=>({...idle,x:Math.cos(t/50),y:Math.sin(t/37),aim:t/30})

test('own movement is predicted exactly at 0, 60 and 120 ms, corrections stay rare with jitter',()=>{
  for(const [rtt,jitter,limit] of [[0,0,2],[60,0,4],[120,0,6],[60,15,40],[120,30,60]]){
    const net=network([{loadout:{kit},play:wander}],{rtt,jitter})
    quiet(net.room)
    let worst=0
    for(let t=1;t<HZ*20;t++){
      net.frame(t)
      if(t>HZ)worst=Math.max(worst,Math.hypot(net.links[0].remote.offset.x,net.links[0].remote.offset.y))
    }
    const {remote,seat}=net.links[0]
    assert.ok(remote.corrections<=limit,`rtt ${rtt} jitter ${jitter}: ${remote.corrections}`)
    assert.ok(worst<30,`rtt ${rtt} jitter ${jitter}: jump ${worst}`)
    // Lag may shift time, but both sides stand on one path.
    const real=net.room.hero(seat.id).p
    assert.ok(net.links[0].log.some(p=>distance(p,real)<6),'path')
  }
})

test('a shot the server cannot pay for disappears, energy is spent once',()=>{
  for(const loadout of [{kit},program('Управляемая ракета')])for(const rtt of [0,60,120]){
    let fire=false
    const net=network([{loadout,play:()=>({...idle,fire,cursor:{x:500,y:0}})}],{rtt})
    quiet(net.room)
    net.run(1,60)
    const {remote,seat}=net.links[0],me=net.room.hero(seat.id)
    // The server knows about a loss of energy before the player does.
    me.energy=10
    fire=true
    net.frame(60)
    assert.ok(remote.mini.shots.length>0||rtt===0)
    fire=false
    net.run(61,64)
    assert.equal(net.room.world.shots.filter(s=>s.owner===seat.id).length,0)
    net.run(64,64+Math.ceil(rtt/MS)+4)
    assert.equal(remote.mini.shots.length,0)
    // The player's view runs ahead of the server by the unconfirmed steps, never by a second payment.
    const ahead=remote.mini.heroes[0].energy-me.energy
    assert.ok(ahead>-1&&ahead<=remote.pending.length*.95+1,'energy '+ahead)
  }
})

test('dash and shot on the last energy resolve the same on both sides, repeated packets act once',()=>{
  const net=network([{loadout:{kit},play:t=>({...idle,x:1,aim:0,fire:t===70,dash:t===70})}],{rtt:120})
  quiet(net.room)
  net.run(1,60)
  const {seat,remote}=net.links[0],me=net.room.hero(seat.id)
  me.energy=40
  const seen=[]
  const receive=net.room.receive.bind(net.room)
  // Every packet arrives three times.
  net.room.receive=(s,data)=>{for(let i=0;i<3;i++)receive(s,data)}
  for(let t=60;t<110;t++){net.frame(t);seen.push(me.energy)}
  const drops=seen.filter((e,i)=>i&&e<seen[i-1])
  assert.equal(drops.length,1)
  assert.ok(seat.queue.length<=MAX_QUEUE)
  net.run(110,140)
  assert.equal(remote.offset.x<1,true)
  assert.equal(remote.mini.shots.length,net.room.world.shots.filter(s=>s.owner===seat.id).length)
})

test('flooding inputs buys no speed and bad data changes nothing',()=>{
  const room=new Room(),seat=room.join('А',{kit},'t')
  quiet(room)
  room.tick()
  const me=room.hero(seat.id),start=me.p
  for(let t=0;t<60;t++){
    room.receive(seat,Array.from({length:30},(_,i)=>({...idle,x:1,seq:t*30+i+1})))
    room.tick()
  }
  assert.ok(distance(start,me.p)<=4.7*60+1e-6)
  const newest=seat.newest
  for(const bad of [null,'x',[null],[{}],[{...idle,seq:1e9,x:5}],[{...idle,seq:1e9,aim:NaN}],[{...idle,seq:1e9,cursor:{x:Infinity,y:0}}],
    [{...idle,seq:1.5}],[{...idle,seq:1e9,fire:1}]])room.receive(seat,bad)
  assert.equal(seat.newest,newest)
  assert.equal(readInput({...idle,seq:1,evil:1}).evil,undefined)
  for(const bad of [null,{},{kit:{}},{kit:{...kit,power:999}},{program:{version:VERSION,ops:[]}},{program:'let a'}])
    assert.equal(typeof readLoadout(bad),'string')
  assert.deepEqual(Object.keys(readLoadout({kit:{...kit,evil:1}}).kit),Object.keys(kits[0]))
  assert.equal(readLoadout({...program('Мина'),title:'  \u202eОчень длинное название программы '}).title.length<=16,true)
})

test('two players see each other, score kills and return to their seat after a break',()=>{
  let shoot=false
  const net=network([
    {loadout:program('Управляемая ракета'),play:(t,l)=>({...idle,fire:shoot&&t%120<90,aim:0,cursor:{x:120,y:40}})},
    {loadout:{kit:examples[3]},play:()=>idle}],{rtt:60,jitter:10})
  quiet(net.room)
  const [a,b]=net.links,ha=net.room.hero(a.seat.id),hb=net.room.hero(b.seat.id)
  net.frame(1)
  net.room.world.crates=[]
  ha.p=ha.prev={x:-145,y:40};hb.p=hb.prev={x:120,y:40}
  net.run(2,40)
  const seen=a.remote.view(40*MS)
  assert.equal(seen.heroes[0].id,0)
  const enemy=seen.heroes.find(h=>h.id===a.remote.swap(b.seat.id))
  assert.ok(distance(enemy.p,hb.p)<1)
  shoot=true
  let bursts=0
  for(let t=40;t<440;t++){
    net.frame(t)
    bursts+=a.remote.effects(t*MS).filter(e=>e.kind==='burst'&&e.source===0).length
  }
  assert.equal(ha.kills,1)
  assert.equal(ha.score,100)
  assert.equal(bursts,1)
  b.cut=true
  net.room.leave(b.seat)
  net.run(440,460)
  hb.score=77
  const back=net.room.join('П1',{kit},'new',b.seat.token)
  assert.equal(back.id,b.seat.id)
  assert.equal(net.room.hero(back.id).score,77)
  net.room.leave(back)
  for(let i=0;i<=HOLD_SEAT+1;i++){
    net.room.world.crates=[]
    if(i%600===0)net.run(1e6+i,1e6+i+1);else{net.room.world.tick++}
  }
  net.room.tick()
  assert.equal(net.room.seats.has(back.id),false)
})

test('a full room of programs keeps quotas, snapshots stay small and views stay valid',()=>{
  const names=samples.map(([n])=>n)
  const net=network(Array.from({length:SEATS},(_,i)=>({loadout:i%3?program(names[(i*5)%names.length]):{kit:examples[i%examples.length]},
    play:t=>({...idle,x:Math.cos(t/60+i),y:Math.sin(t/43+i),aim:t/25+i,fire:(t+i*7)%50<25,dash:(t+i*11)%120<3,
      cursor:{x:300*Math.cos(t/40+i),y:300*Math.sin(t/40+i)}})})),{rtt:80,jitter:20})
  assert.equal(net.room.join('Лишний',{kit},'x'),undefined)
  let bytes=0,count=0,ms=0
  for(let t=1;t<HZ*20;t++){
    const start=performance.now()
    net.frame(t)
    ms+=performance.now()-start
    for(const id of net.room.seats.keys())
      assert.ok(net.room.world.shots.filter(s=>s.owner===id).length<=MAX_SHOTS)
    if(t%60===0)for(const l of net.links){
      bytes+=JSON.stringify(net.room.snapshot(l.seat)).length;count++
      const w=l.remote.view(t*MS)
      assert.deepEqual(w.gems.length,net.room.world.gems.length)
      assert.equal(new Set(w.heroes.map(h=>h.id)).size,13)
      assert.ok(w.heroes.every(h=>Number.isFinite(h.p.x)&&Number.isFinite(h.aim)&&h.kit.count))
      assert.ok(w.shots.every(s=>Number.isFinite(s.p.x)&&s.owner>=0&&s.owner<13))
    }
  }
  assert.ok(bytes/count<12000,'bytes '+bytes/count)
  console.log('снимок',Math.round(bytes/count),'байт, кадр комнаты с 8 клиентами',(ms/(HZ*20)).toFixed(2),'мс')
})

test('one tap never becomes a second paid volley while packets are late',()=>{
  const room=new Room(),seat=room.join('А',{kit},'t')
  quiet(room);room.tick()
  room.receive(seat,[{...idle,fire:true,seq:1}])
  let volleys=0
  for(let i=0;i<29;i++){room.tick();volleys+=room.world.effects.filter(e=>e.kind==='shot'&&e.id===seat.id).length}
  assert.equal(volleys,1)
  // A held rocket keeps flying whole through the same gap and is dropped after it.
  const lab=new Room(),pilot=lab.join('Б',program('Управляемая ракета'),'t')
  quiet(lab);lab.tick()
  lab.world.crates=[]
  lab.hero(pilot.id).p={x:-145,y:40}
  lab.receive(pilot,[{...idle,fire:true,cursor:{x:900,y:40},seq:1}])
  for(let i=0;i<60;i++)lab.tick()
  assert.equal(lab.world.shots.filter(s=>s.owner===pilot.id).length,1)
  // The button is still down when packets return. That is not a second press.
  for(let i=2;i<10;i++){
    lab.receive(pilot,[{...idle,fire:true,cursor:{x:900,y:40},seq:i}])
    lab.tick()
  }
  assert.equal(lab.world.shots.filter(s=>s.owner===pilot.id).length,1)
})

test('a crowded queue keeps a release and the next press',()=>{
  const room=new Room(),seat=room.join('А',program('Управляемая ракета'),'t')
  quiet(room);room.tick()
  const list=[1,1,1,0,1,1,1,1].map((fire,i)=>({...idle,fire:!!fire,cursor:{x:900,y:0},seq:i+1}))
  room.receive(seat,list)
  assert.ok(seat.queue.length<=MAX_QUEUE)
  assert.deepEqual(seat.queue.map(q=>q.fire).filter((f,i,a)=>f!==a[i-1]),[true,false,true])
  const energy=room.hero(seat.id).energy
  for(let i=0;i<MAX_QUEUE;i++)room.tick()
  // Two launches and one split happened, both launches were paid.
  assert.ok(room.hero(seat.id).energy<energy-60)
  assert.equal(room.world.shots.filter(s=>s.owner===seat.id).length,9)
})

test('changing the weapon in flight never replays old steps with the new one',()=>{
  let fire=true
  const net=network([{loadout:{kit},play:t=>({...idle,x:1,fire,cursor:{x:900,y:0}})}],{rtt:120})
  quiet(net.room)
  net.run(1,60)
  const [link]=net.links,next=program('Мина')
  link.up.push({at:60*MS+60,equip:wire(next)})
  link.lastUp=60*MS+60
  link.remote.equip(wire(next))
  fire=false
  for(let t=60;t<90;t++){
    net.frame(t)
    assert.equal(link.remote.mini.shots.length,0,'step '+t)
    assert.ok(Math.hypot(link.remote.offset.x,link.remote.offset.y)<30)
  }
  assert.equal(link.remote.mini.codes[0].program.ops.length,3)
})

test('a stalled player keeps a bounded backlog and a newcomer starts healthy',()=>{
  const room=new Room()
  room.hero(0).hp=3
  const seat=room.join('А',{kit},'t')
  room.tick()
  const me=room.hero(seat.id)
  assert.deepEqual([me.hp,me.energy,me.dead,me.shield>0],[100,100,0,true])
  for(let i=0;i<HZ*60;i++)room.tick()
  assert.ok(seat.effects.length<=200)
  assert.equal(readInput({...idle,seq:1,aim:1e308}),undefined)
})

test('a state of the previous program moves nothing after a change',()=>{
  const old=wire(program('Телепорт')),pearl=old.program.ops.find(op=>op.op==='jump').handle
  const room=new Room(),seat=room.join('A',old,'a'),remote=new Remote(seat.id,wire(old))
  quiet(room)
  const send=input=>room.receive(seat,wire([remote.tick({...idle,...input})]))
  for(let t=0;t<40;t++){send({fire:t===5});room.tick();remote.receive(wire(room.snapshot(seat)),t*MS)}
  assert.ok(remote.mini.shots.length,'the round flies')
  // The new program calls its round by the same name. This state left the host before the change.
  const next={program:{...old.program,ops:old.program.ops.map(op=>({...op,handle:pearl}))},title:'Вторая'}
  room.tick()
  const late=wire(room.snapshot(seat))
  remote.equip(wire(next))
  remote.receive(late,41*MS)
  assert.equal(remote.mini.shots.length,0)
  const from={...remote.mini.heroes[0].p}
  remote.tick({...idle,dash:true})
  assert.ok(distance(from,remote.mini.heroes[0].p)<1)
  room.equip(seat,next)
  room.tick()
  remote.receive(wire(room.snapshot(seat)),43*MS)
  // The new state is accepted at once, with the unconfirmed press on top.
  assert.equal(remote.mini.tick,room.world.tick+remote.pending.length)
})

test('a snapshot cannot replace the own program',()=>{
  const load=wire(program('Мина')),room=new Room(),seat=room.join('A',load,'a'),remote=new Remote(seat.id,load)
  room.tick()
  const snap=wire(room.snapshot(seat))
  Object.assign(snap.code,{program:null,ran:[1],armed:true})
  remote.receive(snap,0)
  remote.tick(idle)
  assert.deepEqual(remote.mini.codes[0].program,load.program)
  assert.equal(remote.mini.codes[0].armed,false)
})
