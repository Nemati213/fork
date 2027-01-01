// Local match host. Serves the built game and one room from a single process.
//   node host/main.mjs          only this computer
//   node host/main.mjs --lan    also computers in the same network
// PORT changes the port, LAG and JITTER (ms) imitate a slow connection.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {networkInterfaces} from 'node:os'
import {extname,join,normalize,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {WebSocketServer} from 'ws'
import {Room,readLoadout,packShots,SEATS,SNAPSHOT_TICKS} from '../src/room.ts'
import {HZ} from '../src/abilities.ts'

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.wav':'audio/wav'}
const DIST=fileURLToPath(new URL('../dist/',import.meta.url))

export function roomSize(args,env){
  const flags=args.filter(a=>a==='--size'||a.startsWith('--size='))
  if(!flags.length&&env===undefined)return
  const flag=flags[0],value=flag==='--size'?args[args.indexOf(flag)+1]:flag?.slice(7)??env
  if(flags.length<=1&&(value==='16'||value==='32'))return Number(value)
  throw new Error('Размер комнаты должен быть 16 или 32. Пример: npm run host -- --size 32')
}

export function snapshots(room){
  const large=room.capacity>SEATS,phase=room.world.tick%SNAPSHOT_TICKS
  let frame,heroes,shots,stock
  return seat=>{
    // Spread large broadcasts over adjacent steps without changing each client's rate.
    if(phase!==(large?seat.id%SNAPSHOT_TICKS:0))return
    const first=!seat.stocked
    frame??=room.frame()
    if(!large)return JSON.stringify({type:'snap',snap:room.snapshot(seat,frame)})
    // One complete public view for this step, even on very wide screens.
    if(!shots){
      const {bytes,extra}=packShots(frame.shots)
      shots=JSON.stringify({data:Buffer.from(bytes).toString('base64'),extra})
      heroes=frame.heroes.map(row=>JSON.stringify(row))
    }
    const others=heroes.filter((_,i)=>frame.heroes[i][0]!==seat.id)
    const snap=room.privateSnapshot(seat,frame.stock)
    // Positions are static and a reconnect always gets the full map.
    if(!first&&snap.supplies){
      const {crates,gems}=snap.supplies
      stock??={crates:crates.map(c=>[c.hp,c.wait,c.loot]),gems:gems.map(g=>g.wait)}
      snap.stock=stock
      delete snap.supplies
    }
    return '{"type":"snap","snap":{"shots":'+shots+',"others":['+others.join(',')+'],'+JSON.stringify(snap).slice(1)+'}'
  }
}

export function host({lag=0,jitter=0,dist=DIST,size}={}){
  const room=new Room(size),links=new Map()
  const http=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    const path=decode(req.url),file=path&&normalize(join(dist,path==='/'?'index.html':path))
    if(req.method!=='GET'||!file||!file.startsWith(dist.endsWith(sep)?dist:dist+sep)||!mime[extname(file)])return res.writeHead(404).end()
    try{
      const bytes=await readFile(file)
      res.writeHead(200,{'Content-Type':mime[extname(file)]}).end(bytes)
    }catch{res.writeHead(404).end(path==='/'?'Сначала выполните npm run build':'')}
  })
  function decode(url){try{return decodeURIComponent(new URL(url,'http://x').pathname)}catch{return ''}}
  const sockets=new WebSocketServer({server:http,path:'/ws',maxPayload:64*1024,verifyClient:({origin,req})=>{
    // A page from another site must not play from this browser. The dev server differs only by port,
    // and a player may type a neighbour's address into the game running on their own computer.
    try{
      const page=new URL(origin).hostname
      return ['localhost','127.0.0.1','[::1]'].includes(page)||page===new URL('http://'+req.headers.host).hostname
    }catch{return false}
  }})
  // Both directions keep their order, as a real connection does.
  function delayed(act){
    let last=0
    return value=>{
      if(!lag&&!jitter)return act(value)
      last=Math.max(last,performance.now()+lag/2+Math.random()*jitter)
      setTimeout(act,last-performance.now(),value)
    }
  }
  const tell=(link,value)=>{if(link.socket.readyState===1)link.send(JSON.stringify(value))}
  function crowd(){
    room.changed=false
    const players=room.players()
    for(const link of links.values())if(link.seat)tell(link,{type:'players',players})
  }
  sockets.on('connection',socket=>{
    const link={socket,seat:undefined,alive:true,budget:0,send:delayed(text=>{if(socket.readyState===1)socket.send(text)})}
    links.set(socket,link)
    const read=delayed(text=>{
      if(socket.readyState!==1)return
      let m
      try{m=JSON.parse(text)}catch{return socket.close(1003)}
      if(!m||typeof m!=='object')return socket.close(1003)
      if(m.type==='input'){if(link.seat)room.receive(link.seat,m.list);return}
      if(m.type!=='join'&&m.type!=='equip')return
      const loadout=readLoadout(m.loadout),gear=Number.isSafeInteger(m.gear)?m.gear:0
      if(typeof loadout==='string'){
        // The page takes its last accepted weapon back when it reads the number.
        return tell(link,{type:'error',text:loadout,...(link.seat&&m.type==='equip'?{gear}:{})})
      }
      if(m.type==='equip'){
        if(link.seat)room.change(link.seat,loadout,gear)
        return
      }
      if(link.seat)return
      const seat=room.join(m.name,loadout,randomUUID(),m.token,gear)
      if(!seat){tell(link,{type:'error',text:'В комнате нет свободных мест'});return socket.close(1013)}
      // The same player opened a second window. The newer one keeps the hero.
      for(const other of links.values())if(other!==link&&other.seat===seat){other.seat=undefined;other.socket.close(4000,'replaced')}
      link.seat=seat
      tell(link,{type:'welcome',id:seat.id,token:seat.token,players:room.players()})
      crowd()
    })
    // One player's strange message may cost them the connection, never the match.
    const safely=text=>{try{read(text)}catch(e){console.error('Сообщение отклонено:',e.message);socket.close(1011)}}
    socket.on('message',data=>{
      // A page sends about 60 messages a second. Ten times more is not a player.
      if(++link.budget>600)return socket.close(1008)
      safely(String(data))
    })
    socket.on('pong',()=>{link.alive=true})
    socket.on('error',()=>{})
    socket.on('close',()=>{
      links.delete(socket)
      if(link.seat){room.leave(link.seat);crowd()}
    })
  })
  const pulse=setInterval(()=>{
    for(const link of links.values()){
      if(!link.alive){link.socket.terminate();continue}
      link.alive=false
      link.socket.ping()
    }
  },5000)
  const relief=setInterval(()=>{for(const link of links.values())link.budget=0},1000)
  let last=performance.now(),acc=0
  const loop=setInterval(()=>{
    const now=performance.now()
    acc=Math.min(acc+(now-last)*HZ/1000,15)
    last=now
    while(acc>=1){
      acc--
      // An empty room waits, so nobody returns to an endless battle of bots.
      if(!room.seats.size)continue
      room.tick()
      if(room.changed)crowd()
      const encode=snapshots(room)
      for(const link of links.values()){
        // A connection that cannot keep up skips frames and does not pile them up.
        if(!link.seat||link.socket.readyState!==1||link.socket.bufferedAmount>=262144)continue
        const text=encode(link.seat)
        if(text)link.send(text)
      }
    }
  },4)
  return {http,room,close(){
    clearInterval(loop);clearInterval(pulse);clearInterval(relief)
    for(const link of links.values())link.socket.terminate()
    sockets.close()
    return new Promise(done=>http.close(done))
  }}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const lan=process.argv.includes('--lan'),port=Number(process.env.PORT??8790)
  let size
  try{size=roomSize(process.argv,process.env.SIZE)}
  catch(e){
    console.error(e.message)
    process.exit(1)
  }
  const {http,room}=host({size,lag:Number(process.env.LAG??0),jitter:Number(process.env.JITTER??0)})
  http.on('error',e=>{
    console.error(e.code==='EADDRINUSE'?'Порт '+port+' занят. Закройте другой хост или задайте PORT.':e.message)
    process.exit(1)
  })
  http.listen(port,lan?'0.0.0.0':'127.0.0.1',()=>{
    console.log('FORK на этом компьютере  http://localhost:'+port)
    console.log('Героев:',room.players().filter(p=>!p.giant).length,'· мест для игроков:',room.capacity)
    if(lan)for(const net of Object.values(networkInterfaces()).flat())
      if(net.family==='IPv4'&&!net.internal)console.log('Для соседей по сети     http://'+net.address+':'+port)
  })
}
