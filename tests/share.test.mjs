import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {written} from '../src/lab-blocks.ts'
import {readProgram} from '../src/lab.ts'
import {readLoadout,Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'
import {Online} from '../src/online.ts'
import {idle} from '../src/abilities.ts'

const wire=v=>JSON.parse(JSON.stringify(v)),program=compile(samples[0][1])
const plain=ops=>ops.map(({line,handle,...op})=>op)

test('a program is shown to others only when its author agrees',()=>{
  const room=new Room()
  const open=readLoadout(wire({program,title:'Ракета',open:true})),closed=readLoadout(wire({program,title:'Секрет'}))
  assert.equal(open.open,true)
  for(const odd of [{program,title:'x',open:'yes'},{program,title:'x',open:1},{program,title:'x',open:false}])assert.equal(readLoadout(wire(odd)).open,undefined)
  const a=room.join('A',open,'a'),b=room.join('B',open,'b'),c=room.join('C',open,'c')
  for(const h of room.world.heroes)if(!room.seats.has(h.id))h.dead=1e7
  let seq=0
  // A stands next to B and fires once. C is far away.
  function duel(){
    const [x,y,z]=[a,b,c].map(s=>room.hero(s.id))
    for(const h of [x,y,z])Object.assign(h,{dead:0,shield:0,hp:100,energy:100})
    x.p=x.prev={x:-100,y:40};y.p=y.prev={x:-30,y:40};z.p=z.prev={x:1500,y:900}
    y.hp=1
    const seen={b:[],c:[]}
    for(let t=0;t<40;t++){
      room.receive(a,[{...idle,seq:++seq,fire:t===2}])
      room.tick()
      if(y.dead===100)room.equip(a,readLoadout(wire({program:compile(samples[3][1]),title:'Другая',open:true})))
      if(t%2)for(const key of ['b','c'])seen[key].push(wire(room.snapshot(key==='b'?b:c)))
    }
    assert.ok(y.dead&&y.killer===a.id)
    return seen
  }
  const first=duel(),lessons=first.b.filter(s=>'lesson' in s)
  // The beaten player gets it once, exactly the program that won.
  assert.deepEqual(lessons.map(s=>s.lesson),[{id:a.id,title:'Ракета',program}])
  const others=JSON.stringify([first.c,room.players()])
  assert.ok(!others.includes('"ops"')&&!others.includes('lesson'))
  // The author may change his mind with the next program, and a kit shows nothing.
  room.equip(a,closed)
  assert.deepEqual(duel().b.filter(s=>'lesson' in s).map(s=>s.lesson),[null])
})

test('a player who lost the connection while falling still gets the program after his return',()=>{
  const room=new Room(),load=readLoadout(wire({program,title:'Ракета',open:true}))
  const a=room.join('A',load,'a'),b=room.join('B',load,'b')
  room.tick();room.snapshot(b)
  room.leave(b)
  b.lesson={id:a.id,title:'Ракета',program}
  assert.equal(room.join('B',load,'b2','b'),b)
  assert.deepEqual(wire(room.snapshot(b)).lesson,{id:a.id,title:'Ракета',program})
  assert.ok(!('lesson' in wire(room.snapshot(b))))
})

test('a refused program gives the last accepted one back, a refused return ends the wait',()=>{
  const sent=[],real=globalThis.WebSocket
  let closed=0
  globalThis.WebSocket=class{readyState=1;send(text){sent.push(JSON.parse(text))}close(){closed++}}
  try{
    const good={program,title:'Первая'},bad={program:{...program,version:1},title:'Чужая'}
    const game=new Online('host:1','A',good,true,()=>{}),room=new Room()
    game.socket.onopen()
    const seat=room.join('A',readLoadout(sent[0].loadout),'a',undefined,sent[0].gear)
    const snap=()=>{room.tick();game.receive({type:'snap',snap:wire(room.snapshot(seat))})}
    game.receive({type:'welcome',id:seat.id,token:'a',players:room.players()})
    snap()
    // Two bad ones in a row. The answer about the first is already out of date.
    game.equip(bad);game.equip({...bad,title:'Ещё одна'})
    game.receive({type:'error',text:'нет',gear:1})
    assert.equal(game.loadout.title,'Ещё одна')
    game.receive({type:'error',text:'Нужна программа версии',gear:2})
    assert.equal(game.loadout.title,'Первая')
    assert.equal(game.refused,'Нужна программа версии')
    const last=sent.at(-1)
    room.equip(seat,readLoadout(last.loadout),last.gear)
    snap()
    assert.equal(game.remote.mini.tick,room.world.tick)
    assert.equal(game.status,'playing')
    // Coming back to the weapon in hand keeps the rounds that were paid for.
    room.receive(seat,[{...idle,seq:900,fire:true}]);room.hero(seat.id).dead=0;room.tick()
    assert.equal(room.world.shots.filter(s=>s.owner===seat.id).length,1)
    game.equip(bad)
    game.receive({type:'error',text:'нет',gear:sent.at(-1).gear})
    room.change(seat,readLoadout(sent.at(-1).loadout),sent.at(-1).gear)
    assert.equal(room.world.shots.filter(s=>s.owner===seat.id).length,1)
    snap()
    assert.equal(game.remote.mini.shots.length,1)
    // A good one is confirmed while a bad one is already on its way.
    game.equip({program,title:'Вторая'})
    const second=sent.at(-1)
    room.equip(seat,readLoadout(second.loadout),second.gear)
    room.tick()
    const late={type:'snap',snap:wire(room.snapshot(seat))}
    game.equip(bad)
    game.receive(late)
    game.receive({type:'error',text:'нет',gear:sent.at(-1).gear})
    assert.equal(game.loadout.title,'Вторая')
    game.receive({type:'error',text:'В комнате нет свободных мест'})
    assert.equal(game.status,'closed')
    assert.equal(closed,1)
  }finally{globalThis.WebSocket=real}
})

test('the answer about showing the code belongs to the connection, not to the storage',()=>{
  const sent=[],real=globalThis.WebSocket
  globalThis.WebSocket=class{readyState=1;constructor(){this.at=sent.length}send(text){sent.push(JSON.parse(text))}close(){}}
  try{
    for(const open of [false,true]){
      sent.length=0
      const game=new Online('host:1','A',{program,title:'Ракета'},open,()=>{})
      game.socket.onopen()
      // A program chosen before the answer to join is counted by both sides too.
      game.equip({program,title:'Вторая'})
      const room=new Room(),seat=room.join('A',readLoadout(sent[0].loadout),'a',undefined,sent[0].gear)
      room.equip(seat,readLoadout(sent[1].loadout),sent[1].gear)
      game.receive({type:'welcome',id:seat.id,token:'a',players:room.players()})
      assert.equal(game.remote.gear,seat.gear)
      game.equip({kit:room.hero(5).kit});game.equip({program,title:'Третья'})
      assert.deepEqual(sent.map(m=>[m.type,m.loadout.open]),[['join',open],['equip',open],['equip',undefined],['equip',open]])
      for(const m of sent)if(m.loadout.program)assert.equal(!!readLoadout(m.loadout).open,open)
    }
  }finally{globalThis.WebSocket=real}
})

test('the winner is found under his local number and his program can be written as code',()=>{
  const room=new Room(),load=readLoadout(wire({program,title:'Ракета',open:true}))
  const a=room.join('A',load,'a'),seat=room.join('B',load,'b'),view=new Remote(seat.id,wire(load))
  room.tick()
  seat.lesson={id:a.id,title:'Ракета',program}
  view.receive(wire(room.snapshot(seat)),0)
  // Seat 0 killed the player of seat 1, on his screen the winner has number 1.
  assert.equal(view.swap(view.lesson.id),1)
  assert.deepEqual(plain(compile(written(readProgram(view.lesson.program))).ops),plain(program.ops))
  // The next death may teach nothing.
  room.tick()
  view.receive(wire(room.snapshot(seat)),20)
  assert.ok(view.lesson)
  room.tick()
  seat.lesson=null
  view.receive(wire(room.snapshot(seat)),40)
  assert.equal(view.lesson,undefined)
})

test('every program survives the way through data, odd names never reach the text',()=>{
  for(const [name,source] of samples){
    const ops=compile(source).ops,text=written(readProgram(wire({version:program.version,ops})))
    assert.deepEqual(plain(compile(text).ops),plain(ops),name)
  }
  for(const odd of ['a;alert(1)//','let','</b>','два слова','`${x}`','self','on','a\nb']){
    const data=readProgram(wire({...program,ops:program.ops.map(op=>({...op,handle:odd}))}))
    assert.equal(typeof data,'object',odd)
    const text=written(data)
    assert.ok(!text.includes(odd)||odd==='let'||odd==='on',odd)
    assert.match(text,/^let shot1\n/)
    assert.deepEqual(plain(compile(text).ops),plain(program.ops),odd)
  }
  // Two rounds stay two rounds.
  const pair=compile(samples.find(([n])=>n==='Клещи')[1]),names=['x y','x-y']
  const both=written({...pair,ops:pair.ops.map(op=>op.event==='tick'?op:{...op,handle:names[op.handle==='left'?0:1]})})
  assert.match(both,/^let shot1, shot2\n/)
})
