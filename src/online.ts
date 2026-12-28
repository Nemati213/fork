import {idle,type Input} from './abilities.ts'
import {Remote} from './remote.ts'
import type {Loadout,Player,Sent} from './room.ts'
import type {World} from './world.ts'

// Keeps one connection to a match host and hands ready frames to the page.
export type Status='connecting'|'playing'|'lost'|'closed'
const TOKEN='fork:seat'
const memory={
  get(host:string){try{return sessionStorage.getItem(TOKEN+host)??undefined}catch{return undefined}},
  set(host:string,token:string){try{sessionStorage.setItem(TOKEN+host,token)}catch{ /* private mode */ }}
}
export function hostAddress(text:string){
  const value=text.trim().replace(/^(https?|wss?):\/\//,'').replace(/\/.*$/,'')
  try{
    const url=new URL('http://'+value)
    return url.hostname&&!url.username?url.hostname+':'+(url.port||'8790'):''
  }catch{return ''}
}

export class Online{
  status:Status='connecting'
  message='Подключаемся…'
  remote?:Remote
  ping=0
  host:string
  name:string
  loadout:Loadout
  // The player's answer for this connection. The page may be unable to keep it, and
  // another tab may store a different one.
  open:boolean
  gear=0
  // The last weapon the host has shown a state of, and why it refused a newer one.
  accepted?:Loadout
  worn=new Map<number,Loadout>()
  refused=''
  changed:()=>void
  socket?:WebSocket
  outbox:Sent[]=[]
  sentAt=new Map<number,number>()
  tries=0
  retry=0
  heard=0
  constructor(host:string,name:string,loadout:Loadout,open:boolean,changed:()=>void){
    this.host=host;this.name=name;this.loadout=loadout;this.open=open;this.changed=changed
    this.worn.set(0,loadout)
    this.connect()
  }
  set(status:Status,message=''){
    this.status=status;this.message=message
    this.changed()
  }
  connect(){
    let socket:WebSocket
    try{socket=new WebSocket('ws://'+this.host+'/ws')}
    catch{this.set('closed','Браузер не разрешил подключиться к '+this.host);return}
    this.socket=socket
    socket.onopen=()=>this.send({type:'join',name:this.name,token:memory.get(this.host),...this.outfit})
    socket.onmessage=e=>{if(this.socket===socket)this.receive(JSON.parse(String(e.data)))}
    socket.onclose=e=>{
      if(this.socket!==socket||this.status==='closed')return
      if(e.code===4000){this.set('closed','Этот герой открыт в другом окне.');return}
      if(!this.remote&&this.tries>=2){this.set('closed',this.message.startsWith('Подключ')?'Хост '+this.host+' не отвечает. Запустите npm run host.':this.message);return}
      if(this.tries>=8){this.set('closed','Связь с хостом потеряна.');return}
      this.set(this.remote?'lost':'connecting',this.remote?'Связь прервалась, возвращаемся…':this.message)
      this.retry=window.setTimeout(()=>this.connect(),Math.min(4000,400*2**this.tries++))
    }
  }
  get outfit(){
    const {loadout,open,gear}=this
    return {loadout:'program' in loadout?{...loadout,open}:loadout,gear}
  }
  send(value:unknown){if(this.socket?.readyState===1)this.socket.send(JSON.stringify(value))}
  receive(m:{type:string,id?:number,token?:string,players?:Player[],snap?:Parameters<Remote['receive']>[0],text?:string,gear?:number}){
    const now=performance.now()
    if(m.type==='welcome'){
      this.tries=0;this.outbox=[];this.sentAt.clear()
      this.remote=new Remote(m.id!,this.loadout,this.gear)
      this.remote.players=m.players!
      memory.set(this.host,m.token!)
      this.set('playing')
    }else if(m.type==='players'&&this.remote){this.remote.players=m.players!;this.changed()}
    else if(m.type==='snap'&&this.remote){
      this.heard=now
      const sent=this.sentAt.get(m.snap!.ack)
      if(sent!==undefined)this.ping+=(now-sent-this.ping)*(this.ping?.1:1)
      for(const seq of this.sentAt.keys())if(seq<=m.snap!.ack)this.sentAt.delete(seq)
      this.remote.receive(m.snap!,now)
      // The state may belong to a weapon that has been changed once more since.
      const {gear}=m.snap!
      this.accepted=this.worn.get(gear)??this.accepted
      for(const n of this.worn.keys())if(n<gear)this.worn.delete(n)
    }else if(m.type==='error'){
      // Another weapon is already on its way.
      if(m.gear!==undefined&&m.gear!==this.gear)return
      if(m.gear!==undefined&&this.accepted){
        this.refused=m.text!
        this.equip(this.accepted)
        this.changed()
        return
      }
      // Without a seat there is nothing to wait for.
      this.set('closed',m.text!)
      this.socket?.close(1000)
    }
  }
  equip(loadout:Loadout){
    this.loadout=loadout
    this.gear++
    this.worn.set(this.gear,loadout)
    this.remote?.equip(loadout,this.gear)
    this.send({type:'equip',...this.outfit})
  }
  tick(input:Input){
    if(this.status!=='playing'||!this.remote)return
    const sent=this.remote.tick(input)
    this.sentAt.set(sent.seq,performance.now())
    this.outbox.push(sent)
  }
  // Several steps can fall into one drawn frame. Send them together.
  flush(){
    if(!this.outbox.length)return
    this.send({type:'input',list:this.outbox})
    this.outbox=[]
  }
  frame(dt:number):World|undefined{
    const {remote}=this
    if(!remote)return
    remote.settle(dt)
    const now=performance.now(),w=remote.view(now)
    if(w)w.effects=remote.effects(now)
    return w
  }
  // The hero must not keep running while the page sleeps.
  rest(){
    this.tick({...idle,cancelHeld:true})
    this.flush()
  }
  get late(){return this.status==='playing'&&performance.now()-this.heard>1500}
  close(){
    clearTimeout(this.retry)
    this.set('closed')
    this.socket?.close(1000)
  }
}
