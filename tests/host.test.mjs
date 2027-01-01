import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {WebSocket} from 'ws'
import {host} from '../host/main.mjs'
import {idle,kits} from '../src/abilities.ts'
import {compile,starter} from '../src/lab-compiler.ts'
import {VERSION} from '../src/lab.ts'

async function start(t,options){
  const game=host(options)
  await once(game.http.listen(0,'127.0.0.1'),'listening')
  t.after(()=>game.close())
  const port=game.http.address().port
  async function client(origin='http://127.0.0.1:5173'){
    const socket=new WebSocket('ws://127.0.0.1:'+port+'/ws',{origin}),seen=[],waiting=[]
    socket.on('message',data=>{
      seen.push(JSON.parse(data))
      for(const w of [...waiting])if(w.test(seen.at(-1))){waiting.splice(waiting.indexOf(w),1);w.done(seen.at(-1))}
    })
    await once(socket,'open')
    return {socket,seen,send:v=>socket.send(typeof v==='string'?v:JSON.stringify(v)),
      until:test=>seen.find(test)??new Promise(done=>waiting.push({test,done})),
      next:test=>new Promise(done=>waiting.push({test,done}))}
  }
  return {game,port,client}
}
const loadout={kit:kits[0]}

test('two sockets share one battle, inputs move the right hero, a token returns the seat',async t=>{
  const {game,client}=await start(t)
  const a=await client(),b=await client('http://127.0.0.1:8790')
  a.send({type:'join',name:'Аня',loadout})
  const me=await a.until(m=>m.type==='welcome')
  b.send({type:'join',name:'Боря',loadout:{program:compile(starter),title:'Ракета'}})
  const other=await b.until(m=>m.type==='welcome')
  assert.deepEqual([me.id,other.id],[0,1])
  const crowd=await a.until(m=>m.type==='players'&&m.players[1].human)
  assert.deepEqual(crowd.players.slice(0,2).map(p=>[p.name,p.title,p.human]),[['Аня','Стрелок',true],['Боря','Ракета',true]])
  assert.equal(JSON.stringify(crowd).includes(me.token),false)
  a.send({type:'input',list:Array.from({length:4},(_,i)=>({...idle,x:-1,seq:i+1}))})
  const {snap}=await a.next(m=>m.type==='snap'&&m.snap.ack===4)
  assert.ok(snap.me.id===0&&snap.others.length===13)
  b.send({type:'input',list:[{...idle,fire:true,cursor:{x:0,y:0},seq:1}]})
  const shot=await a.next(m=>m.type==='snap'&&m.snap.shots.some(s=>s.owner===1&&s.power===40))
  assert.equal('handle' in shot.snap.shots.find(s=>s.owner===1),false)
  b.socket.terminate()
  await a.next(m=>m.type==='players')
  const again=await client()
  again.send({type:'join',name:'Боря',loadout,token:other.token})
  assert.equal((await again.until(m=>m.type==='welcome')).id,1)
  // A second window with the same token takes the hero over.
  const twin=await client()
  twin.send({type:'join',name:'Боря',loadout,token:other.token})
  const [code]=await once(again.socket,'close')
  assert.equal(code,4000)
  assert.equal((await twin.until(m=>m.type==='welcome')).id,1)
  assert.equal(game.room.seats.get(1).online,true)
})

test('foreign pages, garbage and floods cannot disturb the room',async t=>{
  const {game,client,port}=await start(t)
  const strange=new WebSocket('ws://127.0.0.1:'+port+'/ws',{origin:'https://evil.example'})
  const [error]=await once(strange,'error')
  assert.match(error.message,/401/)
  // The game opened on the player's own computer may join a neighbour.
  const own=await client('http://localhost:8790')
  own.socket.close()
  const good=await client()
  good.send({type:'join',name:'',loadout})
  await good.until(m=>m.type==='welcome')
  for(const text of ['{','5','null']){
    const bad=await client()
    bad.send(text)
    assert.equal((await once(bad.socket,'close'))[0],1003)
  }
  const liar=await client()
  liar.send({type:'input',list:[{...idle,seq:1}]})
  liar.send({type:'equip',loadout})
  liar.send({type:'join',loadout:{kit:{...kits[0],power:9999}}})
  assert.equal((await liar.until(m=>m.type==='error')).text,'Недопустимая сборка')
  assert.equal(game.room.seats.size,1)
  // Objects that cannot be turned into numbers or strings must not stop the host.
  const odd={toString:1,valueOf:1}
  good.send({type:'equip',n:odd,loadout})
  good.send({type:'input',list:[{...idle,seq:odd,x:odd}]})
  good.send({type:'equip',loadout:{kit:{...kits[0],name:odd,delays:odd}}})
  good.send({type:'equip',loadout:{program:{version:VERSION,ops:[{op:'create',line:1,handle:odd,event:odd,speed:odd}]},title:odd}})
  await good.next(m=>m.type==='snap')
  const flood=await client()
  for(let i=0;i<700;i++)flood.send({type:'input',list:[]})
  assert.equal((await once(flood.socket,'close'))[0],1008)
  await good.next(m=>m.type==='snap')
})

test('the host serves only files of the built game',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'fork-host-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(join(dir,'dist'))
  writeFileSync(join(dir,'dist','index.html'),'игра')
  writeFileSync(join(dir,'secret.js'),'secret')
  const {port}=await start(t,{dist:join(dir,'dist')})
  const get=path=>new Promise(done=>request({host:'127.0.0.1',port,path},r=>{let s='';r.on('data',d=>s+=d);r.on('end',()=>done([r.statusCode,s]))}).end())
  assert.deepEqual(await get('/'),[200,'игра'])
  for(const path of ['/../secret.js','/%2e%2e/secret.js','/..%5csecret.js','/%','/none.js','/index.html%00.js'])
    assert.equal((await get(path))[0],404,path)
})
