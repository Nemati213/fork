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
import {Room,readLoadout,SNAPSHOT_TICKS} from '../src/room.ts'
import {HZ} from '../src/abilities.ts'

const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml',
  '.woff2':'font/woff2','.wav':'audio/wav'}
const DIST=fileURLToPath(new URL('../dist/',import.meta.url))

export function host({lag=0,jitter=0,dist=DIST}={}){
  const room=new Room(),links=new Map()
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
      const loadout=readLoadout(m.loadout)
      if(typeof loadout==='string')return tell(link,{type:'error',text:loadout})
      if(m.type==='equip'){
        if(link.seat)room.equip(link.seat,loadout)
        return
      }
      if(link.seat)return
      const seat=room.join(m.name,loadout,randomUUID(),m.token)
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
      if(room.world.tick%SNAPSHOT_TICKS===0)for(const link of links.values()){
        // A connection that cannot keep up skips frames and does not pile them up.
        if(link.seat&&link.socket.bufferedAmount<262144)tell(link,{type:'snap',snap:room.snapshot(link.seat)})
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
  const {http}=host({lag:Number(process.env.LAG??0),jitter:Number(process.env.JITTER??0)})
  http.on('error',e=>{
    console.error(e.code==='EADDRINUSE'?'Порт '+port+' занят. Закройте другой хост или задайте PORT.':e.message)
    process.exit(1)
  })
  http.listen(port,lan?'0.0.0.0':'127.0.0.1',()=>{
    console.log('FORK на этом компьютере  http://localhost:'+port)
    if(lan)for(const net of Object.values(networkInterfaces()).flat())
      if(net.family==='IPv4'&&!net.internal)console.log('Для соседей по сети     http://'+net.address+':'+port)
  })
}
