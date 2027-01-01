import test from 'node:test'
import assert from 'node:assert/strict'
import {idle,examples,HZ,MAX_SHOTS} from '../src/abilities.ts'
import {samples} from '../src/lab-compiler.ts'
import {distance} from '../src/map.ts'
import {SEATS} from '../src/room.ts'
import {kit,MS,network,program,quiet,wander} from './network.mjs'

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
      assert.equal(new Set(w.heroes.map(h=>h.id)).size,14)
      assert.ok(w.heroes.every(h=>Number.isFinite(h.p.x)&&Number.isFinite(h.aim)&&h.kit.count))
      assert.ok(w.shots.every(s=>Number.isFinite(s.p.x)&&s.owner>=0&&s.owner<14))
    }
  }
  assert.ok(bytes/count<12000,'bytes '+bytes/count)
  console.log('снимок',Math.round(bytes/count),'байт, кадр комнаты с 8 клиентами',(ms/(HZ*20)).toFixed(2),'мс')
})
