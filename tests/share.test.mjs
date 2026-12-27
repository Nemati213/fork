import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {written} from '../src/lab-blocks.ts'
import {readProgram} from '../src/lab.ts'
import {readLoadout,Room} from '../src/room.ts'
import {Remote} from '../src/remote.ts'

const wire=v=>JSON.parse(JSON.stringify(v)),program=compile(samples[0][1])
const plain=ops=>ops.map(({line,handle,...op})=>op)

test('a program is shown to others only when its author agrees',()=>{
  const room=new Room()
  const open=readLoadout(wire({program,title:'Ракета',open:true})),closed=readLoadout(wire({program,title:'Секрет'}))
  assert.equal(open.open,true)
  for(const odd of [{program,title:'x',open:'yes'},{program,title:'x',open:1},{program,title:'x',open:false}])assert.equal(readLoadout(wire(odd)).open,undefined)
  const a=room.join('A',open,'a'),b=room.join('B',closed,'b'),rows=()=>wire(room.players())
  assert.deepEqual(rows()[a.id].program,program)
  assert.ok(!('program' in rows()[b.id])&&rows().slice(2).every(p=>!('program' in p)))
  // The author may change his mind with the next program, a kit shows nothing.
  room.equip(a,closed)
  assert.ok(!('program' in rows()[a.id]))
  room.equip(b,open)
  assert.ok('program' in rows()[b.id])
  room.equip(b,readLoadout(wire({kit:room.hero(2).kit})))
  assert.ok(!('program' in rows()[b.id]))
})

test('the winner is found under his local number and his program can be written as code',()=>{
  const room=new Room(),load=readLoadout(wire({program,title:'Ракета',open:true}))
  room.join('A',load,'a')
  const seat=room.join('B',load,'b'),view=new Remote(seat.id,wire(load))
  view.players=wire(room.players())
  // Seat 0 killed the player of seat 1, on his screen the winner has number 1.
  const winner=view.players.find(p=>view.swap(p.id)===1)
  assert.equal(winner.name,'A')
  assert.deepEqual(plain(compile(written(readProgram(winner.program))).ops),plain(program.ops))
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
