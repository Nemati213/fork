import {bearing,BLAST,idle,volley,type Kit} from './abilities.ts'
import {create,step} from './world.ts'
import {distance,along,angle,walls,type Point} from './map.ts'
import {drawDrone,shell} from './shell.ts'
import {satellite,spawn,traceShot} from './flight.ts'

const blue='#237bfa'
export function demonstration(canvas:HTMLCanvasElement,edit:(barrel:number,angle:number)=>void){
  const c=canvas.getContext('2d')!
  let start={x:-148,y:40}
  let w=create(undefined,'range'),ability=false,k=w.heroes[0].kit
  let handles:Point[]=[],drag=-1,time=0,last=0,offset=0,zoom=1,mark=0
  let guides:Point[][]=[]
  const ripples:{p:Point,r:number,born:number}[]=[]
  function reset(){
    w=create(k,'range')
    // Place the shooter between the target and a real arena wall for ricochets.
    const rebound=k.bounce&&!ability
    start=rebound?{x:64,y:-14}:{x:-148,y:40}
    w.heroes[0].p=start
    w.heroes[1].p=rebound?{x:-186,y:-14}:{x:155,y:40}
    time=0;ripples.length=0
  }
  function change(kit:Kit,aux:boolean,selected:number){
    k=kit;ability=aux;mark=selected
    if(drag<0){
      offset=ability||k.bounce||k.layout==='ring'||k.layout==='manual'||k.spread>100?0:-144
      zoom=ability?.87:1
    }
    reset()
    handles=[];guides=[]
    if(ability)return
    for(const [j,packet] of volley(k,0)[0].packets.entries()){
      const seed=spawn(packet,start,0,0)
      const reach=offset===0?166:237
      const end=along(seed.p,packet.aim,reach)
      handles.push(end)
      guides.push(...traceShot(seed))
      if(k.layout==='manual'&&j===mark)handles[j]=along(start,bearing(k,j)*Math.PI/180,reach)
    }
  }
  function local(e:PointerEvent){
    const r=canvas.getBoundingClientRect()
    return {x:start.x+((e.clientX-r.left)*720/r.width-360-offset)/zoom,
      y:start.y+((e.clientY-r.top)*460/r.height-230)/zoom}
  }
  function move(e:PointerEvent){
    if(drag<0)return
    const p=local(e)
    if(distance(p,start)>20)edit(drag,Math.round(angle(start,p)*180/Math.PI))
  }
  canvas.onpointerdown=e=>{
    if(ability||e.button!==0)return
    const p=local(e)
    let gap=30
    handles.forEach((v,j)=>{if(distance(v,p)<gap){drag=j;gap=distance(v,p)}})
    if(drag<0&&k.layout==='manual')drag=mark
    if(drag<0){reset();return}
    canvas.setPointerCapture(e.pointerId)
    move(e)
  }
  canvas.onpointermove=move
  canvas.onlostpointercapture=()=>{drag=-1;change(k,ability,mark)}
  function dot(p:Point,r:number,fill:string,stroke='',line=2){
    c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2)
    if(fill){c.fillStyle=fill;c.fill()}
    if(stroke){c.lineWidth=line;c.strokeStyle=stroke;c.stroke()}
  }
  function path(points:Point[],col:string,width:number){
    c.beginPath()
    for(const p of points)c.lineTo(p.x,p.y)
    c.lineWidth=width;c.strokeStyle=col;c.stroke()
  }
  function tick(now:number){
    time+=Math.min(3,(now-last)*.037)
    last=now
    if(time>Math.max(82,ability?k.wait+86:85))reset()
    while(w.tick<time){
      const trigger=w.tick===6
      step(w,{0:{...idle,fire:trigger&&!ability,dash:trigger&&ability}})
      for(const e of w.effects)if(e.kind==='blast'||e.kind==='wall'||e.kind==='split'||e.kind==='hit'){
        ripples.push({p:e.p,r:e.kind==='blast'?BLAST:e.kind==='hit'?38:20,born:w.tick})
      }
    }
    const me=w.heroes[0],target=w.heroes[1]
    c.setTransform(canvas.width/720,0,0,canvas.height/460,0,0)
    c.clearRect(0,0,720,460)
    c.translate(360+offset,230);c.scale(zoom,zoom);c.translate(-start.x,-start.y)
    c.lineJoin=c.lineCap='round'
    for(const b of walls){
      c.beginPath();c.roundRect(b.x,b.y,b.w,b.h,12)
      c.fillStyle='#d5e4f6';c.fill();c.strokeStyle='#b8cfec';c.lineWidth=3;c.stroke()
      c.beginPath();c.roundRect(b.x+7,b.y+7,b.w-14,b.h-14,8);c.strokeStyle='#edf6ff';c.stroke()
    }
    if(!ability){
      c.setLineDash([6,9])
      for(const points of guides)path(points,'#74adf9',2.8)
      c.setLineDash([])
      if(k.layout==='manual'||k.layout==='fan'){
        dot(start,offset===0?166:237,'','#277df41e',2.5)
      }
      if(k.layout==='manual'||drag>=0)path([start,handles[mark]],blue,3)
    }else if(k.direction!=='stay'){
      const end=along(start,k.direction==='back'?Math.PI:0,k.range)
      path([start,end],'#04b69d2b',48)
      c.setLineDash([10,10]);path([start,end],'#10bba7',5);c.setLineDash([])
      dot(start,27,'#f3fcff','#15bdaa',4)
      dot(end,27,'#d7f8f6','#15bdaa',4)
    }
    if(!target.dead){
      const p=target.p
      dot(p,33,target.flash?'white':'#ff6778','#b3324a',4)
      dot(p,22,'white');dot(p,12,'#fc576e')
      path([{x:p.x-30,y:p.y+49},{x:p.x+30,y:p.y+49}],'#cfdeef',8)
      path([{x:p.x-30,y:p.y+49},{x:p.x-30+target.hp*.6,y:p.y+49}],'#fa536e',8)
    }
    for(const b of w.shots){
      path([along(b.p,b.aim+Math.PI,27),b.p],'#418bff60',b.radius*1.6)
      dot(b.p,b.radius+1,blue,b.bounces?'#36cdac':'#1758ba',2)
      dot(b.p,b.radius*.5,b.blast?'#ffc341':'#acdcff')
    }
    for(const r of ripples){
      const f=(w.tick-r.born)/15
      if(f>=1)continue
      c.globalAlpha=1-f
      dot(r.p,Math.max(1,r.r*Math.sqrt(f)),r.r===BLAST?'#ffbf3b44':'#fff9',r.r===BLAST?'#ffa72d':blue,4)
      c.globalAlpha=1
    }
    if(k.action==='orbit')for(const j of [0,1]){
      const base=ability&&k.origin==='start'&&w.queue.length?start:me.p
      drawDrone(c,satellite(base,j,w.tick),0,blue)
    }
    const anchor=w.queue[0]?.anchor
    if(anchor)dot(anchor,29,'#7acaff66',blue,3)
    shell(c,k,me.p,0,'#378aff','#1457b9','#82ddff',Math.max(0,1-(k.cooldown-me.cool)/6),false,false,1.58)
    if(!ability){
      handles.forEach((v,j)=>{
        const chosen=k.layout==='manual'&&mark===j
        dot(v,chosen?15:10,'white',chosen?'#1359df':'#418cfe',3)
        dot(v,chosen?7:4,blue)
      })
    }
  }
  return {change,tick,reset}
}
