import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {createHash} from 'node:crypto'
import {examples,idle,MAX_SHOTS,MAX_EVENTS,slots} from '../src/abilities.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {R,valid,distance} from '../src/map.ts'
import {Room,MAX_QUEUE} from '../src/room.ts'
import {Remote} from '../src/remote.ts'
import {host,roomSize,snapshots} from '../host/main.mjs'

test('the default world matches every recorded step',()=>{
  const room=new Room(),hash=createHash('sha256')
  // By name: a new sample in the list must not change this battle.
  const played=['Управляемая ракета','Дробовик','Самонаведение','Дрон-стрелок'].map(name=>samples.find(([n])=>n===name))
  for(let id=0;id<8;id++)room.join('P'+id,id%2?{kit:examples[id%examples.length]}:
    {program:compile(played[id/2][1]),title:played[id/2][0]},'t'+id)
  for(let seq=1;seq<=1800;seq++){
    for(const [id,seat] of room.seats){
      const aim=seq/25+id
      room.receive(seat,[{...idle,seq,aim,x:Math.cos(aim),y:Math.sin(seq/43+id),
        fire:(seq+id*7)%50<25,dash:(seq+id*11)%120<3,cursor:{x:300,y:-100}}])
    }
    room.tick()
    // The counter of spent energy, the moment of a stop, the third button and the program version are newer than this record.
    // The boss is still far away, and without him everything is as it was before he was invented.
    hash.update(JSON.stringify(room.world,(key,value)=>['used','stopLife','extraDown'].includes(key)?undefined:key==='version'?8:
      key==='heroes'?value.filter(h=>!h.giant):value))
  }
  // Recorded again with prices and grudges of the free battle. With both worth nothing and their
  // fields left out the old hash matched, so only the points are new.
  assert.equal(hash.digest('hex'),'618521d8960555311b0a9dc55fd5d70427001baf4a5ce1a0eba8c5d0e75370fe')
})

test('host sizes are explicit and the command line overrides SIZE',()=>{
  assert.equal(roomSize([]),undefined)
  assert.equal(roomSize([],'16'),16)
  assert.equal(roomSize(['--size=32']),32)
  assert.throws(()=>roomSize(['--size=8']),/16.*32/)
  assert.throws(()=>roomSize(['--size','16','--size','32']),/16.*32/)
  assert.equal(roomSize(['--size','32'],'16'),32)
  for(const value of ['','0','8','13','16.5','33','32x','--lan']){
    assert.throws(()=>roomSize([],value),/16.*32/)
    assert.throws(()=>roomSize(['--size',value]),/16.*32/)
  }
  assert.throws(()=>roomSize(['--size'],'16'),/16.*32/)
})

function clearSpawns(heroes){
  for(const h of heroes){
    assert.ok(!h.dead&&valid(h.p))
    for(const o of heroes)if(o!==h)assert.ok(distance(o.p,h.p)>=2*R)
  }
}
const wire=value=>JSON.parse(JSON.stringify(value))
const kit={kit:examples[3]}
for(const size of [16,32]){
  test(size+' live sockets fill the host and a token reclaims the last seat',{timeout:15000},async t=>{
    const game=host({size})
    await once(game.http.listen(0,'127.0.0.1'),'listening')
    t.after(()=>game.close())
    const url='ws://127.0.0.1:'+game.http.address().port+'/ws'
    async function join(token){
      const socket=new WebSocket(url,{origin:'http://127.0.0.1'})
      await once(socket,'open')
      socket.send(JSON.stringify({type:'join',loadout:kit,token}))
      const [data]=await once(socket,'message')
      return {socket,...JSON.parse(data)}
    }
    let last
    for(let i=0;i<size;i++){
      last=await join()
      assert.equal(last.id,i)
    }
    assert.ok(last.players.every(p=>p.human||p.giant))
    assert.equal((await join()).type,'error')
    last.socket.close()
    await once(last.socket,'close')
    const back=await join(last.token)
    assert.equal(back.id,size-1)
    const snap=await new Promise(resolve=>back.socket.on('message',data=>{
      const m=JSON.parse(data)
      if(m.type==='snap')resolve(m.snap)
    }))
    assert.equal(snap.me.id,size-1)
    assert.equal(snap.others.length,size)
  })

  test(size+' seats, separate spawns and a reserved place on return',()=>{
    const r=new Room(size)
    // The boss has no seat.
    const heroes=()=>r.world.heroes.filter(h=>!h.giant)
    assert.deepEqual([heroes().length,r.world.heroes.length],[size,size+1])
    clearSpawns(heroes())
    assert.ok(r.players().every(p=>!p.human))
    for(let i=0;i<size;i++)assert.equal(r.join('P'+i,kit,'t'+i).id,i)
    assert.ok(r.players().every(p=>p.human||p.giant))
    assert.equal(r.join('extra',kit,'x'),undefined)
    for(let t=0;t<50;t++){
      for(const h of heroes()){
        h.p={x:0,y:0}
        h.dead=1
      }
      r.tick()
      clearSpawns(heroes())
    }
    const last=r.seats.get(size-1)
    r.hero(last.id).score=123
    r.leave(last)
    r.tick()
    assert.equal(r.players()[last.id].human,false)
    assert.equal(r.join('extra',kit,'x','wrong'),undefined)
    assert.equal(r.join('back',kit,'new',last.token),last)
    assert.equal(r.hero(last.id).score,123)
  })

  test(size+' players keep quotas and identical results in reverse order',()=>{
    const a=new Room(size),b=new Room(size)
    const loads=samples.map(([title,source])=>({title,program:compile(source)}))
    for(let i=0;i<size;i++)for(const r of [a,b]){
      const load=i%2?loads[(i-1)/2%loads.length]:{kit:examples[(i/2)%examples.length]}
      r.join('P'+i,load,'t'+i)
    }
    b.seats=new Map([...b.seats].reverse())
    const last=a.seats.get(size-1),remote=new Remote(last.id,last.loadout)
    remote.players=a.players()
    // The boss walks in at once and takes his part in the fight.
    for(const r of [a,b])r.hero(size).dead=1
    for(let t=1;t<=360;t++){
      b.world.heroes.reverse()
      for(const r of [a,b]){
        for(const [id,s] of r.seats){
          const aim=t/11+id
          r.receive(s,Array.from({length:t%60?1:12},(_,i)=>({...idle,seq:12*t+i,aim,x:Math.cos(aim),y:Math.sin(aim),
            fire:(t+id)%41<23,dash:(t+id)%91===0,cursor:{x:200,y:50}})))
          assert.ok(s.queue.length<=MAX_QUEUE)
        }
        r.tick()
      }
      const w=a.world
      const used=Array(size+1).fill(0),events=Array(size+1).fill(0)
      for(const s of w.shots)used[s.owner]+=slots(s)
      for(const e of w.queue){
        events[e.owner]++
        for(const p of e.packets)used[e.owner]+=slots(p)
      }
      assert.ok(used.every(n=>n<=MAX_SHOTS)&&events.every(n=>n<=MAX_EVENTS))
      assert.ok(w.heroes.every(h=>h.energy>=0&&h.energy<=100))
      if(t%12!==1)continue
      assert.deepEqual(w,b.world)
      const {snap}=JSON.parse(snapshots(a)(last))
      const now=t*1000/60
      remote.receive(snap,now)
      if(snap.stock||snap.supplies)assert.deepEqual(remote.supplies,wire({crates:w.crates,gems:w.gems}))
      const shots=a.frame().shots.filter(s=>s.owner!==last.id)
      assert.deepEqual(wire(remote.history.at(-1).snap.shots),wire(shots))
      const view=remote.view(now)
      assert.deepEqual(view.heroes.map(h=>h.id),w.heroes.map(h=>h.id))
      assert.deepEqual(remote.mini.heroes[0].p,a.hero(last.id).p)
      assert.ok(view.shots.every(s=>Number.isFinite(s.p.x)&&s.owner>=0&&s.owner<=size))
    }
  })
}

test('a shared 32-seat frame restores public rounds and keeps prediction private',()=>{
  const room=new Room(32),w=room.world
  const a=room.join('A',kit,'a')
  room.join('B',kit,'b')
  const b=room.join('C',kit,'c')
  const shot={owner:a.id,p:{x:-1984.34,y:1481.47},aim:-Math.PI,speed:26,radius:13,power:60,life:44,
    turn:0,bounces:2,blast:true,split:false}
  w.shots=[shot,{...shot,owner:b.id,p:{x:1987.654,y:-1480.9},speed:899/60,life:239,power:100,blast:false,
    radius:9,bounces:5,handle:'private',born:0,nextShot:37,field:{radius:110,mode:'reflect',line:9},push:{reach:220,force:-200}},
    {...shot,owner:31,speed:0,bounces:0,born:0}]
  const encode=snapshots(room)
  for(const seat of [b,a]){
    const {snap}=JSON.parse(encode(seat)),remote=new Remote(seat.id,kit)
    remote.receive(snap,0)
    const actual=remote.history[0].snap,expected=wire(room.snapshot(seat))
    assert.deepEqual(wire(actual.shots),expected.shots)
    assert.deepEqual(actual.others,expected.others)
    assert.deepEqual(actual.own,expected.own)
    assert.deepEqual(remote.mini.shots,expected.own.map(s=>({...s,owner:0})))
    assert.equal(JSON.stringify(snap.shots).includes('private'),false)
  }
})

test('a distant incoming round stays in view history while the player closes the gap',()=>{
  const room=new Room(32),seat=room.join('A',kit,'a'),w=room.world,remote=new Remote(seat.id,kit)
  for(const h of w.heroes)h.dead=h.id===seat.id?0:1000
  w.crates=[]
  w.gems=[]
  room.hero(seat.id).p={x:-1700,y:1400}
  w.shots=[{owner:31,p:{x:1700,y:1400},aim:Math.PI,speed:15,radius:9,power:30,life:240,
    turn:0,bounces:0,blast:false,split:false,born:0}]
  const down=[]
  let gap
  for(let t=1;t<=170;t++){
    room.receive(seat,[remote.tick({...idle,x:1})])
    room.tick()
    const text=snapshots(room)(seat)
    if(text)down.push(JSON.parse(text).snap)
    const now=t*1000/60
    if(down[0]?.t<=t-4)remote.receive(down.shift(),now)
    const view=remote.view(now)
    if(t<6)continue
    assert.equal(view.shots.length,1)
    gap=distance(view.heroes[0].p,view.shots[0].p)
    if(t===6)assert.ok(gap>3200)
  }
  assert.ok(gap<300)
})

test('a packed well reaches the other player with its reach and force',()=>{
  const room=new Room(16),program=compile(`let a
on.press("LMB", () => { a = projectile.create({speed: 80, energy: 60}); a.stop() })
on.tick(p => p.push(170, -170))`)
  const author=room.join('А',{program,title:'Воронка'},'a'),viewer=room.join('Б',kit,'b'),remote=new Remote(viewer.id,kit)
  for(let seq=1;seq<=60;seq++){
    // The hero appears on the first step, a button held since then is no press.
    room.receive(author,[{...idle,seq,fire:seq>5,cursor:{x:0,y:0}}])
    room.tick()
    const text=snapshots(room)(viewer)
    if(text)remote.receive(JSON.parse(text).snap,seq*1000/60)
  }
  const last=remote.history.at(-1).snap,well=last.shots.find(s=>s.push)
  assert.deepEqual(well?.push,{reach:170,force:-170})
  assert.equal(well.owner,author.id)
  assert.ok(last.shots.filter(s=>s!==well).every(s=>s.push===undefined))
})

test('a player who comes back with the same program finds the objects already paid for',()=>{
  const program=compile(`let a
on.press("LMB", () => { a = projectile.create({speed: 80, energy: 100}); a.stop() })`)
  for(const size of [undefined,32]){
    const room=new Room(size),load={program,title:'Мина'}
    const seat=room.join('А',load,'t')
    // The button is down since the first step. Large rooms put the hero in place a step later.
    for(let seq=1;seq<=4;seq++){room.receive(seat,[{...idle,seq,fire:true}]);room.tick()}
    const own=()=>room.world.shots.filter(s=>s.owner===seat.id).length
    assert.equal(own(),1,String(size))
    room.leave(seat)
    assert.equal(room.join('А',wire(load),'t2','t'),seat)
    assert.equal(own(),1)
    // A new name of the same program changes nothing either.
    room.join('А',{program,title:'Капкан'},'t2','t')
    assert.equal(own(),1)
    assert.equal(room.players().find(p=>p.id===seat.id).title,'Капкан')
    room.join('А',kit,'t3','t')
    assert.equal(own(),0)
  }
})

test('a round shown ahead of time bounces instead of entering the wall',()=>{
  const room=new Room(16),seat=room.join('А',kit,'a'),remote=new Remote(seat.id,kit)
  for(const h of room.world.heroes)if(h.id!==seat.id)h.dead=1e6
  room.world.crates=[]
  for(let i=0;i<8;i++){
    room.world.shots=room.world.shots.filter(s=>s.owner!==seat.id)
    if(i===2)room.world.shots.push({owner:5,p:{x:285,y:0},aim:0,speed:15,radius:9,power:9,life:200,turn:0,bounces:3,split:false,blast:false})
    room.tick()
    remote.receive(wire(room.snapshot(seat)),i*1000/60)
  }
  let seen=0
  for(let now=0;now<500;now+=4){
    const s=remote.view(now)?.shots.find(s=>s.owner===remote.swap(5))
    if(!s)continue
    seen++
    assert.ok(valid(s.p,8.9)&&valid(s.prev,8.9),JSON.stringify([s.p,s.prev]))
  }
  assert.ok(seen>5)
})

test('a tap in the very first step counts in every room, a foreign bomb goes out in time',()=>{
  const program=compile(`let a
on.press("LMB", () => { a = projectile.create({speed: 80, energy: 40}); a.burst() })`)
  for(const size of [undefined,16,32]){
    const room=new Room(size),seat=room.join('А',{program,title:'Бомба'},'a'),viewer=room.join('Б',kit,'b'),remote=new Remote(viewer.id,kit)
    let last
    for(let seq=1;seq<=6;seq++){
      room.receive(seat,[{...idle,seq,fire:seq===1}])
      room.tick()
      if(seq===1)assert.equal(room.world.shots.filter(s=>s.owner===seat.id).length,1,String(size))
      last=room.snapshot(viewer)
      if(seq===2||seq===6)remote.receive(wire(last),seq*1000/60)
    }
    const bomb=now=>remote.view(now)?.shots.find(s=>s.owner===remote.swap(seat.id))
    const shown=[]
    for(let now=0;now<400;now+=5)if(bomb(now))shown.push(bomb(now).life)
    assert.ok(shown.length&&Math.min(...shown)>0)
    assert.ok(shown[0]>shown.at(-1))
  }
})
