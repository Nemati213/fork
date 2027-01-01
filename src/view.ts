import {angle, along, distance, R, X,Y, walls, docks, DOCK_RADIUS, type Point, type Wall} from './map.ts'
import {bounty,CRATE_HP,REVENGE,type Supply} from './arena.ts'
import {ZONE,BULLET,type World,type Hero,type Effect} from './world.ts'
import {BLAST,HZ,volley,type Kit} from './abilities.ts'
import {satellite,spawn,traceShot} from './flight.ts'
import {shell,drawDrone} from './shell.ts'
import {ARRIVAL,GIANT_R,health,size} from './giant.ts'
import {calm,FUSE,type dashPreview} from './lab.ts'
import {ring,type Touch} from './touch.ts'

export const colors=['#358aff','#ff5366','#a16aff','#ff9e32','#00ba96','#f057a2','#796aff','#14b7d4','#eb6c44','#90bc21','#e54748','#c250ee','#efa719',
  '#0083a8','#c02f75','#339843','#924bdb','#ff876f','#3471c4','#9d7421','#3fd1ba','#a94334','#7e91bb',
  '#ee61e3','#007958','#d7bb00','#5362ab','#a96788','#51bce9','#6d812a','#fe347b','#776154',
  // The last one is the paint of the boss, whatever number he has in this battle.
  '#463a63']
const dark=['#1859b4','#b4304c','#693cc0','#c86622','#078570','#ae2b6b','#4b36b6','#0687a3','#b43c28','#578c22','#a9233a','#7f2abe','#b86a0d']
const shine=['#84d5ff','#ff9e9a','#d2adff','#ffe583','#79ffe3','#ffafe7','#bcafff','#96edff','#ffb491','#d9fb89','#ffa28f','#f3a5ff','#ffee8b']
function tint(hex:string,target:number){
  return hex.replace(/[\da-f]{2}/g,pair=>Math.round(parseInt(pair,16)*.65+target*.35).toString(16).padStart(2,'0'))
}
for(const color of colors.slice(dark.length)){
  dark.push(tint(color,0))
  shine.push(tint(color,255))
}
export const names=['Вы','Viper','Pixel','Bolt','Mint','Kira','Glitch','Echo','Ember','Kiwi','Rex','Nova','Volt',
  'Tide','Rose','Moss','Iris','Coral','Cobalt','Bronze','Frost','Rust','Mist','Orchid','Pine','Spark','Dusk','Plum','Sky','Olive','Flare','Stone']
const ink='#263853'
let giant=-1
const paintOf=(id:number)=>id===giant?colors.length-1:id
const tau=Math.PI*2
const canvas=document.querySelector('canvas')!
const c=canvas.getContext('2d',{alpha:false})!
const mini=document.querySelector<HTMLCanvasElement>('#mini')!.getContext('2d')!
const panels=[...document.querySelectorAll<HTMLElement>('.board,#radar,.stats')]
const bounds=new Map<HTMLElement,DOMRect>()
const measure=new ResizeObserver(entries=>{
  for(const {target} of entries)bounds.set(target as HTMLElement,target.getBoundingClientRect())
})
for(const panel of panels)measure.observe(panel)
let width=0,height=0,zoom=1,ratio=1,labView=false
const labOffset=147
const camera={x:-130,y:66}
export const mouse={x:0,y:0,moved:false}
export function resize(){
  labView=canvas.parentElement?.id==='labPlay'
  width=canvas.clientWidth;height=canvas.clientHeight;ratio=Math.min(devicePixelRatio,1.5)
  canvas.width=width*ratio;canvas.height=height*ratio
  zoom=Math.max(.55,Math.min(width/835,height/740,1.42))
  if(labView)zoom=Math.min(width/780,height/620,1.72)
  if(!mouse.moved){mouse.x=width/2+(labView?203:228)*zoom;mouse.y=height/2-(labView?0:106)*zoom}
  for(const panel of panels)bounds.set(panel,panel.getBoundingClientRect())
}
function clearSight(w:World){
  const margin=32*zoom
  for(const [panel,r] of bounds){
    const behind=w.heroes.some(h=>{
      if(h.id===0||h.dead)return false
      const x=width/2+(h.p.x-camera.x)*zoom,y=height/2+(h.p.y-camera.y)*zoom
      return x>r.left-margin&&x<r.right+margin&&y>r.top-margin&&y<r.bottom+margin
    })
    panel.classList.toggle('obscured',behind)
  }
}
export function aim(){
  return Math.atan2(mouse.y-height/2,mouse.x-width/2+(labView?labOffset*zoom:0))
}
export function labCursor(){
  return {x:camera.x+(mouse.x-width/2)/zoom,y:camera.y+(mouse.y-height/2)/zoom}
}
function paint(fill:string,stroke='',line=1){
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.lineWidth=line;c.strokeStyle=stroke;c.stroke()}
}
function rect(x:number,y:number,w:number,h:number,r:number,fill:string,stroke='',line=1){
  c.beginPath();c.roundRect(x,y,w,h,r);paint(fill,stroke,line)
}
function circle(x:number,y:number,r:number,fill:string,stroke='',line=1){
  c.beginPath();c.arc(x,y,r,0,tau);paint(fill,stroke,line)
}
function path(points:number[],fill:string,stroke='',line=1){
  c.beginPath();c.moveTo(points[0],points[1])
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
  if(fill)c.closePath()
  paint(fill,stroke,line)
}
function label(t:string,x:number,y:number,size:number,color:string){
  c.font='1000 '+size+'px "Nunito Variable", sans-serif'
  c.textAlign='center';c.lineWidth=4;c.strokeStyle='#ffffffed';c.strokeText(t,x,y)
  c.fillStyle=color;c.fillText(t,x,y)
}
function block({x,y,w,h}:Wall,n:number){
  c.save();c.translate(x,y)
  // Soft ground cover behind the solid silhouette.
  for(const [u,v,size] of [[n%2?w-7:8,h-7,1],[n%2?7:w-8,3,.74]]){
    c.save();c.translate(u,v);c.scale(size,size)
    for(let i=0;i<5;i++){
      const a=i*2.39+n,px=Math.cos(a)*15,py=Math.sin(a)*13,r=9+i*1.25
      circle(px,py+4,r+1,'#558e922a')
      circle(px,py,r,'#65cba6','#46a98b',1.8)
      circle(px,py-2,r-2,i%2?'#8ce2b0':'#81dbb9')
      circle(px-3,py-6,2.4,'#c6f6cc')
    }
    c.restore()
  }
  rect(3,9,w+1,h,15,'#52709726')
  rect(0,0,w,h,14,'#a8bbd1','#859bb8',3)
  rect(0,-5,w,h-4,14,'#e1eaf5','#97acc5',2.6)
  rect(3,-2,w-6,h-11,11,'','#f8fcff',3)
  rect(7,3,w-14,h-21,8,'#d4dfef')
  c.save();c.beginPath();c.roundRect(7,3,w-14,h-21,8);c.clip()
  path([0,-6,w*.79,-6,w*.22,h,0,h],'#dbe6f3')
  if(n%3===0){
    for(let i=0;i<5;i++){
      const left=w-20-i*18
      path([left,h-17,left+9,h-17,left+24,h-37,left+15,h-37],'#bacce0')
    }
  }else{
    c.translate(w/2,h/2-7)
    if(w<h)c.rotate(Math.PI/2)
    for(let j=-1;j<2;j++){
      rect(-15,j*8-1,30,5,3,'#ecf4ff')
      rect(-15,j*8-2,30,4,2,'#b3c5da')
    }
  }
  c.restore()
  for(const a of [15,w-15])for(const b of [11,h-25]){
    circle(a,b+1,3.8,'#eff7ff');circle(a,b,3.4,'#a7bad1');circle(a,b-1,2.1,'#c7d7e9')
  }
  c.restore()
}
function grid(left:number,top:number,right:number,bottom:number){
  c.fillStyle='#d5e0ed';c.fillRect(left-1,top-1,right-left+2,bottom-top+2)
  rect(-X,-Y,X*2,Y*2,0,'#f3f7fc','#b1c6df',6)
  c.beginPath()
  for(let x=Math.floor(left/40)*40;x<right;x+=40){c.moveTo(x,top);c.lineTo(x,bottom)}
  for(let y=Math.floor(top/40)*40;y<bottom;y+=40){c.moveTo(left,y);c.lineTo(right,y)}
  paint('','#dce6f2',1)
  for(let x=Math.floor(left/200)*200;x<right;x+=200)for(let y=Math.floor(top/200)*200;y<bottom;y+=200){
    path([x-4,y,x+4,y],'','#c2d4e7',2);path([x,y-4,x,y+4],'','#c2d4e7',2)
    const u=x+110+45*Math.sin(x+y),v=y+140+60*Math.sin(x-y)
    circle(u,v,2.5,'#cbdbea');circle(u+8,v-6,1.75,'#cbdbea')
  }
}
function hill(w:World,t:number){
  const tone=w.control>=0?colors[w.control]:'#12bba5'
  c.save();c.translate(w.zone.x,w.zone.y)
  circle(0,0,ZONE,tone+'1f','#ffffff',8)
  circle(0,0,ZONE,'',tone,4)
  circle(0,0,ZONE-5,'',tone+'35',6)
  c.save();c.rotate(t*.06)
  c.setLineDash([12,10]);circle(0,0,ZONE-16,'',tone+'94',2.5);c.setLineDash([])
  c.restore()
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/2)
    path([-12,-ZONE-5,0,-ZONE+7,12,-ZONE-5],tone,'white',2)
  }
  c.globalAlpha=.48
  circle(0,0,36,tone+'30',tone,3)
  path([-9,17,-9,-18],'',tone,5)
  path([-9,-17,13,-17,7,-8,13,1,-9,1],tone)
  c.restore()
}
function gem(p:Point,t:number){
  const x=p.x,y=p.y+2*Math.sin(t*2.7+p.x)
  c.save();c.translate(x,y)
  c.beginPath();c.ellipse(0,14,9,3,0,0,tau);paint('#8a7a4c26')
  path([0,-13,10,0,0,13,-10,0],'#ffca30','#db8a13',2)
  path([0,-11,0,0,-8,0],'#fff598')
  path([0,-11,8,0,0,0],'#ffe974')
  path([8,0,0,10,0,0],'#ffaa18')
  path([-5,0,0,-7],'','white',2)
  c.restore()
}
function dock(p:typeof docks[number],t:number){
  c.save();c.translate(p.x,p.y)
  const tone=p.color
  circle(0,0,DOCK_RADIUS+18,tone+'12')
  circle(0,0,DOCK_RADIUS,tone+'22',tone,4)
  circle(0,0,DOCK_RADIUS-9,'','white',4)
  c.save();c.rotate(-t*.18);c.setLineDash([14,12])
  circle(0,0,DOCK_RADIUS-22,'',tone+'90',5)
  c.restore()
  rect(-35,-12,70,24,5,tone);rect(-12,-35,24,70,5,tone)
  label(p.name,0,-134,24,tone)
  label('Ремонт',0,62,18,tone)
  c.restore()
}
function crate(s:Supply,t:number){
  if(s.wait&&!s.loot)return
  c.save();c.translate(s.x,s.y)
  if(s.loot){
    c.beginPath();c.ellipse(0,14,18,6,0,0,tau);paint('#21777725')
    c.translate(0,Math.sin(t*3)*3)
    rect(-18,-14,36,29,8,'#26bc96','#1d7866',2.5)
    rect(-16,-13,32,23,6,'#ebfff7')
    rect(-10,-5,20,7,2,'#0eb88a');rect(-3.5,-11,7,19,2,'#0eb88a')
  }else{
    rect(-24,-17,51,48,9,'#69513725')
    rect(-24,-23,48,48,8,'#e88d24','#a16427',3)
    rect(-24,-25,48,42,8,'#ffc347','#ab6b28',2.4)
    rect(-21,-22,42,36,6,'','#ffe99a',2)
    rect(-16,-18,32,28,5,'#eea02b','#d4871e',1.8)
    for(const a of [-1,1]){
      for(const b of [-1,1])rect(a*19-3,b*16-7,6,6,1.8,'#fff0b0','#a66720',1.3)
    }
    path([3,-16,-8,-2,-1,-2,-3,8,9,-7,2,-7],'#fff4c8','#ba721f',1.4)
    if(s.hp<CRATE_HP){
      rect(-22,32,44,6,3,ink)
      rect(-20,33.5,40*s.hp/CRATE_HP,3,2,'#ffb627')
    }
  }
  c.restore()
}

function smooth(h:Hero,f:number){
  const dx=h.p.x-h.prev.x,dy=h.p.y-h.prev.y
  if(dx*dx+dy*dy>36)return h.p
  return {x:h.prev.x+dx*f,y:h.prev.y+dy*f}
}
function robot(h:Hero,w:World,t:number,p:Point){
  const {x,y}=p,i=h.id,a=h.aim,k=size(h)/R
  // The body of the boss is the same robot seen through a magnifying glass.
  c.save();c.translate(x,y);c.scale(k,k);c.translate(-x,-y)
  if(h.giant)for(let j=0;j<9;j++){
    c.save();c.translate(x,y);c.rotate(j*tau/9+t*.35)
    path([-5,-22,0,-31,5,-22],'#e0453f',ink,1.4)
    c.restore()
  }
  if(h.shield)circle(x,y,35,colors[paintOf(i)]+'30','white',3)
  const muzzle=effects.find(e=>e.kind==='shot'&&e.id===i&&e.age<.12&&distance(e.p,p)<40)
  const kick=muzzle?(1-muzzle.age/.12)**2:0
  const target=w.targets?.includes(i)
  if(target){
    circle(x,y+6,27,'#415b7f28')
    circle(x,y,26,'white',dark[paintOf(i)],3)
    circle(x,y,21,h.flash?'white':colors[paintOf(i)])
    circle(x,y,14,'white')
    circle(x,y,8,colors[paintOf(i)])
    for(let j=0;j<4;j++){
      const start=along(p,j*Math.PI/2,22),end=along(p,j*Math.PI/2,32)
      path([start.x,start.y,end.x,end.y],'',dark[paintOf(i)],3)
    }
  }else shell(c,h.kit,p,a,colors[paintOf(i)],dark[paintOf(i)],shine[paintOf(i)],kick,(t+i*1.25)%4<.1,h.flash>2)
  if(h.slow){
    // Ice under the feet, thicker for a stronger slow.
    circle(x,y,33,'#8fdcff38','#39aee8',1+h.slow[0]/15)
    c.save();c.translate(x,y);c.rotate(t*.25)
    for(let j=0;j<6;j++){
      c.rotate(Math.PI/3)
      path([-4,-31,0,-41,4,-31],'#dcf5ff','#39aee8',1.8)
    }
    c.restore()
  }
  if(h.poison)for(let j=0;j<4;j++){
    const k=(t*.9+j/4)%1
    c.save();c.globalAlpha=1-k
    circle(x+19*Math.sin(j*2.3+k*2),y+8-46*k,3+2.5*Math.sin(k*Math.PI),'#8ee34a','#3f8f1c',1.6)
    c.restore()
  }
  const pending=w.queue.find(e=>e.owner===i&&e.packets[0]?.orbit!==undefined)
  if(pending||h.kit.action==='orbit'){
    for(const n of [0,1])drawDrone(c,satellite(pending?.anchor??p,n,w.tick),pending?.packets[n]?.aim??a,colors[paintOf(i)])
  }
  c.restore()
  c.save();c.translate(x,y)
  const name=w.caption&&i?w.caption:w.lab&&i&&!target?(w.lab.armed?'Стрелок':'Бот'):w.range&&i?'Мишень':names[i]
  const above=h.giant?-GIANT_R-34:target?-42:-57
  label(name,0,above,18,i?ink:'#1765db')
  // In a battle with code it helps to know what the rival is going to do.
  const weapon=h.giant?h.kit.name:!w.caption&&w.rivals?.[i]
  if(weapon)label(weapon,0,above-19,13,'#7240bf')
  if(!i)path([-8,above-25,8,above-25,0,above-16],colors[paintOf(i)],'white',2)
  // What this head is worth on top of an ordinary victory.
  const price=bounty(h.streak),debt=i&&w.heroes[0].grudge===i?REVENGE:0
  if(price+debt){
    const y=above-(i?(w.rivals?.[i]?40:23):38)
    c.save();c.translate(-20,y-5)
    if(price)path([-10,6,-11,-6,-5,-1,0,-9,5,-1,11,-6,10,6],'#ffc62e','#a8660b',2)
    else for(const s of [-1,1])path([-7*s,-7,7*s,7],'','#cc344e',3.4)
    c.restore()
    label('+'+(price+debt),11,y,16,price?'#a8660b':'#cc344e')
  }
  const hy=h.giant?GIANT_R+18:target?40:50,long=h.giant?140:52
  rect(-long/2-2,hy,long+4,8,4,ink,'white',1.8)
  rect(-long/2,hy+2,long*h.hp/health(h),4,2,h.poison?'#7ccf37':h.giant?'#f0514b':i?colors[paintOf(i)]:'#3cde95')
  c.restore()
}

// Where the boss is going to appear, and how soon.
function arrival(h:Hero,t:number){
  const {x,y}=h.p,left=h.dead/ARRIVAL
  c.save()
  circle(x,y,GIANT_R+14,'#e0453f1f','#e0453f',4)
  circle(x,y,(GIANT_R+14)*(1-left),'#463a6355')
  c.translate(x,y);c.rotate(t*.5);c.setLineDash([16,12])
  circle(0,0,GIANT_R+30,'','#463a63',4)
  c.restore()
  label(String(Math.ceil(h.dead/HZ)),x,y+14,40,'#b3262f')
}

type Fx=Effect & {age:number}
let effects:Fx[]=[]
export function record(w:World){
  const me=w.heroes[0].p
  for(const e of w.effects)if(Math.abs(e.p.x-me.x)<width/zoom/2+260&&Math.abs(e.p.y-me.y)<height/zoom/2+260)effects.push({...e,age:0})
}
export function resetCamera(p:Point){effects=[];Object.assign(camera,p)}
function particles(dt:number){
  for(const e of effects){
    e.age+=dt
    const life=e.kind==='hit'||e.kind==='pickup'||e.kind==='repair'?.6:e.kind==='dash'?.21:e.kind==='shot'?.12:.42
    const f=e.age/life
    if(f>=1)continue
    c.save();c.globalAlpha=1-f
    const col=e.kind==='chip'||e.kind==='open'||e.kind==='pickup'?'#ffb22b':e.kind==='repair'?'#16bc8b':colors[paintOf(e.id)]
    if(e.kind==='jump'){
      // Closes at the old place and opens at the new one.
      circle(e.p.x,e.p.y,40*(1-f),col+'30',col,4)
      circle(e.end!.x,e.end!.y,18+44*f,'#ffffff80',col,5*(1-f)+1)
      for(let j=0;j<8;j++){
        const p=along(e.end!,j*Math.PI/4,24+46*f)
        circle(p.x,p.y,5*(1-f),col)
      }
    }else if(e.end){
      path([e.p.x,e.p.y,e.end.x,e.end.y],'',col+'55',40)
      path([e.p.x,e.p.y,e.end.x,e.end.y],'','#fff',9)
      for(let j=1;j<=6;j++){
        const x=e.p.x+(e.end.x-e.p.x)*j/7,y=e.p.y+(e.end.y-e.p.y)*j/7
        circle(x,y,18*(1-f),'',col+'a0',2)
      }
    }else if(e.kind==='blast'){
      const r=BLAST*Math.min(1,Math.sqrt(f*3))
      circle(e.p.x,e.p.y,r,'#ffb32655','#fb8b24',5)
      circle(e.p.x,e.p.y,r*.7,'#ffdc6144','white',3)
    }else if(e.kind==='block'){
      circle(e.p.x,e.p.y,9+35*f,'#42dfff55','#147aed',4)
      circle(e.p.x,e.p.y,6+27*f,'#ffffffaa','white',3)
    }else if(e.kind==='shot'){
      circle(e.p.x,e.p.y,23+f*10,'',col,4)
    }else{
      const big=e.kind==='burst'||e.kind==='open'
      // Only the boss leaves shares behind, and a hole of his own size.
      const scale=e.kind==='burst'&&e.parts?2.4:1
      if(big){
        circle(e.p.x,e.p.y,(12+82*Math.sqrt(f))*scale,'',col,5*(1-f)*scale)
        circle(e.p.x,e.p.y,(10+54*Math.sqrt(f))*scale,'#ffffff90','#fff',3)
      }
      for(let j=0;j<(big?25:8);j++){
        const d=(big?90:28)*Math.sqrt(f)*(.65+.45*Math.sin(j*7))
        const p=along(e.p,j*2.4,d*scale+8)
        if(big&&j%2){
          c.save();c.translate(p.x,p.y);c.rotate(j+f*6);c.scale(scale,scale)
          rect(-6,-5,12,10,2,j%3?col:'#fff',ink,1.6);c.restore()
        }else circle(p.x,p.y,(big?7:4)*(1-f),col)
      }
      if(e.kind==='hit'&&e.source===0&&f<.35){
        for(let i=0;i<4;i++){
          const a=Math.PI*(.25+i/2),u=along(e.p,a,28+f*24),v=along(e.p,a,39+f*24)
          path([u.x,u.y,v.x,v.y],'','#fff',7)
          path([u.x,u.y,v.x,v.y],'','#1a74ef',3)
        }
      }
      if(e.amount){
        const hurt=e.kind==='hit'
        label((hurt?'-':'+')+e.amount,e.p.x+32,e.p.y-35-f*42,20,hurt?(e.source===0?'#1765db':'#cc344e'):e.kind==='pickup'?'#c58208':'#008f6f')
      }
    }
    c.restore()
  }
  effects=effects.filter(e=>e.age<.65)
}

function minimap(w:World){
  const m=mini
  m.setTransform(192/X,0,0,144/Y,192,144)
  m.fillStyle='#edf4fc';m.fillRect(-X,-Y,X*2,Y*2)
  m.fillStyle='#bfcee2'
  for(const b of walls)m.fillRect(b.x,b.y,b.w,b.h)
  const dot=(p:Point,r:number,color:string,edge:string)=>{
    m.beginPath();m.arc(p.x,p.y,r,0,tau);m.fillStyle=color;m.fill()
    m.lineWidth=22;m.strokeStyle=edge;m.stroke()
  }
  if(!w.range&&!w.duel)dot(w.zone,ZONE,'#80e7ce77','#12bba5')
  if(w.mode==='free')for(const p of docks){
    dot(p,DOCK_RADIUS,p.color,'#fff')
    m.fillStyle='#fff'
    m.fillRect(p.x-60,p.y-17,120,34)
    m.fillRect(p.x-17,p.y-60,34,120)
  }
  const a=width/zoom,b=height/zoom
  m.strokeStyle='#7393c0';m.lineWidth=13
  m.strokeRect(camera.x-a/2,camera.y-b/2,a,b)
  for(const h of w.heroes.slice().reverse())if(!h.dead&&!h.giant)dot(h.p,bounty(h.streak)?118:h.id?65:99,colors[paintOf(h.id)],bounty(h.streak)?'#ffb400':'white')
  const boss=w.heroes[giant]
  if(boss&&(!boss.dead||boss.dead<=ARRIVAL&&boss.dead%30<18))dot(boss.p,150,colors[paintOf(giant)],'#e0453f')
}
let trace:{kit:Kit,p:Point,aim:number,lines:Path2D}|undefined
function rangeGuide(me:Hero){
  if(!trace||trace.kit!==me.kit||trace.aim!==me.aim||distance(trace.p,me.p)>.01){
    const lines=new Path2D()
    for(const packet of volley(me.kit,me.aim)[0].packets){
      for(const points of traceShot(spawn(packet,me.p,me.id,0))){
        lines.moveTo(points[0].x,points[0].y)
        for(let i=1;i<points.length;i++)lines.lineTo(points[i].x,points[i].y)
      }
    }
    trace={kit:me.kit,p:me.p,aim:me.aim,lines}
  }
  c.save()
  c.setLineDash([4,10]);c.lineWidth=2.8;c.strokeStyle='#287cf493'
  c.stroke(trace.lines)
  c.restore()
}
function sticks(touch:Touch){
  for(const s of [touch.left,touch.right]){
    if(!s)continue
    const left=s===touch.left
    const {x,y,r}=ring(s,left,width,height,labView)
    const tone=left?'#079e91':'#2177eb'
    circle(x,y,r,'#ffffff50',tone+'99',2)
    circle(x+s.x*r*.8,y+s.y*r*.8,r*.4,tone+'aa','white',2)
  }
}
export function draw(w:World,dt:number,t:number,showCursor:boolean,keyboardAim:number|null,fraction:number,
  dash?:ReturnType<typeof dashPreview>,touch?:Touch){
  const me=w.heroes[0],boss=w.heroes.find(h=>h.giant)
  giant=boss?boss.id:-1
  // Keep the gun at screen center even through a dash or a dropped frame.
  Object.assign(camera,smooth(me,fraction))
  if(w.lab)camera.x+=w.flip?-labOffset:labOffset
  else clearSight(w)
  const stick=keyboardAim===null?touch?.aim:null
  let reticle=keyboardAim===null?mouse:along({x:width/2,y:height/2},keyboardAim,180*zoom)
  if(stick!=null){
    const center={x:width/2-(w.lab?labOffset*zoom:0),y:height/2}
    const dx=Math.cos(stick),dy=Math.sin(stick)
    // Keep the marker visible at short range and near the edge of a small Lab.
    const pad=w.lab?96:dy>0?136:106
    const limit=Math.min(((dx<0?center.x:width-center.x)-18)/Math.abs(dx),
      (height/2-Math.min(height*.36,pad))/Math.abs(dy))
    reticle=along(center,stick,Math.min(limit,Math.max(100,touch!.reach)*zoom))
  }
  c.setTransform(ratio*zoom,0,0,ratio*zoom,ratio*width/2,ratio*height/2)
  c.translate(-camera.x,-camera.y)
  c.lineCap=c.lineJoin='round'
  const a=width/zoom/2,b=height/zoom/2
  const visible=(p:Point,margin:number)=>Math.abs(p.x-camera.x)<a+margin&&Math.abs(p.y-camera.y)<b+margin
  grid(camera.x-a,camera.y-b,camera.x+a,camera.y+b)
  if(w.mode==='free')for(const d of docks)if(visible(d,180))dock(d,t)
  if(!w.range&&!w.duel&&visible(w.zone,ZONE+15))hill(w,t)
  if(w.ring){
    const {x,y,r}=w.ring
    c.save();c.setLineDash([12,9]);c.lineDashOffset=-t*14
    circle(x,y,r,'#12bba526','#12bba5',4)
    c.restore()
  }
  const coming=!!boss&&boss.dead>0&&boss.dead<=ARRIVAL
  if(coming&&visible(boss.p,GIANT_R+40))arrival(boss,t)
  for(const box of w.crates)if(visible(box,45))crate(box,t)
  for(const g of w.gems)if(!g.wait&&Math.abs(g.x-camera.x)<a+20&&Math.abs(g.y-camera.y)<b+20)gem(g,t)
  walls.forEach((v,i)=>{
    if(v.x<camera.x+a+40&&v.y<camera.y+b+40&&v.x+v.w+40>camera.x-a&&v.y+v.h+40>camera.y-b)block(v,i)
  })
  if(w.range&&!w.lab&&!me.dead&&showCursor)rangeGuide(stick!=null?{...me,aim:stick}:me)
  else if(!me.dead&&showCursor){
    const target={x:camera.x+(reticle.x-width/2)/zoom,y:camera.y+(reticle.y-height/2)/zoom}
    const origin=w.lab?(stick!=null?{x:camera.x-labOffset,y:camera.y}:me.p):camera
    for(let j=60;j<Math.min(distance(origin,target)-20,560);j+=15){
      const p=along(origin,stick??me.aim,j)
      circle(p.x,p.y,2.5,'#388dffba')
    }
  }
  for(const e of w.queue)if(e.anchor&&visible(e.anchor,70)){
    const r=24+Math.min(28,e.due-w.tick)
    circle(e.anchor.x,e.anchor.y,r,colors[paintOf(e.owner)]+'25',colors[paintOf(e.owner)],2)
    circle(e.anchor.x,e.anchor.y,7,colors[paintOf(e.owner)],'white',2)
  }
  if(dash&&!me.dead&&dash.length>=1){
    const tone=me.dashCool||dash.wait?'#7489a3':me.energy<dash.total?'#e56e23':'#079e91'
    const {x,y}=dash.end
    c.save()
    c.setLineDash([9,7])
    path([me.p.x,me.p.y,x,y],'',tone+'ae',3)
    circle(x,y,24,tone+'19',tone,2.5)
    c.restore()
    label(dash.wait?(dash.wait/HZ).toFixed(2).replace('.',',')+' с':'↯ '+dash.cost,x,y+5,16,tone)
  }
  for(const s of w.shots){
    if(!visible(s.p,Math.max(65,s.field?.radius??0,s.push?.reach??0)))continue
    const r=s.radius??BULLET,prev=s.prev??s.p
    const head={x:prev.x+(s.p.x-prev.x)*fraction,y:prev.y+(s.p.y-prev.y)*fraction}
    // A parked shot can be completely hidden under its owner.
    if(s.chargedAt!==undefined&&(!s.speed||s.chargedAt===w.tick)){
      const radius=32+s.power*.1
      circle(head.x,head.y,radius,'','#ffffffa8',5)
      c.beginPath()
      c.arc(head.x,head.y,radius,-Math.PI/2,Math.PI*(s.power/50-.5))
      c.strokeStyle='#ffae18';c.lineWidth=4;c.stroke()
    }
    if(s.sensor){
      const {target,radius}=s.sensor
      const tone=target?'#e2553e':'#057fc5'
      c.save()
      c.setLineDash([6,7])
      circle(head.x,head.y,radius,tone+'0c',tone+'99',2)
      if(target){
        path([head.x,head.y,target.x,target.y],'',tone,2)
        c.setLineDash([])
        circle(target.x,target.y,36,'',tone,2)
      }
      c.restore()
    }
    // A burst waits for a moment. Show how far it reaches.
    if(s.blast&&!s.speed){
      circle(head.x,head.y,BLAST,'#ff7b2918','#ff7b29b0',2)
      circle(head.x,head.y,BLAST*Math.max(0,1-s.life/FUSE),'','#ff7b29',3)
    }
    if(s.push){
      const {reach,force}=s.push
      circle(head.x,head.y,reach,'#7a52e010','#7a52e080',2*calm(s.speed))
      c.save()
      // Rings run inwards for a pull and outwards for a push.
      for(let j=0;j<3;j++){
        const k=(t*.8+j/3)%1
        c.globalAlpha=.55*calm(s.speed)*Math.sin(k*Math.PI)
        circle(head.x,head.y,reach*(force<0?1-k:k),'','#7a52e0',3)
      }
      c.restore()
    }
    if(s.field){
      const {x,y}=head,{mode}=s.field,radius=s.field.radius*calm(s.speed),edge=Math.max(10,radius)*.71
      const color=mode==='reflect'?'#2677f0':'#079e97'
      // A shield smaller than the object itself is hidden behind it.
      if(radius>10){
        circle(x,y,radius,color+'1c','#ffffffd9',6)
        circle(x,y,radius,'',color,3)
        c.save();c.translate(x,y);c.rotate(t*.7)
        c.setLineDash([6,8])
        circle(0,0,radius-6,'',color+'b0',2)
        c.setLineDash([])
        for(let j=0;j<6;j++){
          c.rotate(Math.PI/3)
          const tip=mode==='reflect'?radius+6:radius-6
          path([-6,-radius,0,-tip,6,-radius],color,color,2)
        }
        c.restore()
      }
      circle(x,y,10,color,'white',2)
      circle(x,y,4,'white')
      label(String(s.power),x+edge,y-edge,17,color)
      continue
    }
    if(s.nextShot!==undefined){
      drawDrone(c,head,s.aim,colors[paintOf(s.owner)])
      label(String(s.power),head.x,head.y-21,15,dark[paintOf(s.owner)])
      continue
    }
    if(s.born!==undefined&&!s.speed){
      c.save();c.translate(head.x,head.y)
      for(let j=0;j<4;j++){
        c.rotate(Math.PI/2)
        rect(-3,6,6,10,2,colors[paintOf(s.owner)],ink,2)
      }
      circle(0,0,11,ink,'white',2)
      circle(0,0,6,'#ffb330')
      circle(0,0,3+Math.sin(10*t),'white')
      c.restore()
      label(String(s.power),head.x,head.y-21,15,dark[paintOf(s.owner)])
      continue
    }
    if(s.born!==undefined){
      c.save();c.translate(head.x,head.y);c.rotate(s.aim)
      const flame=31+4*Math.sin(t*56)
      path([-9,-6,-flame,0,-9,6],'#ffb024','#ff8327',2)
      path([-9,-4,-flame+8,0,-9,4],'#fff4be')
      path([-5,-5,-16,-12,-12,0,-16,12,-5,5],colors[paintOf(s.owner)],dark[paintOf(s.owner)],2)
      path([-10,-7,4,-7,15,0,4,7,-10,7],'white',ink,2.4)
      path([4,-6,14,0,4,6],'#ff5366')
      circle(-2,0,3.8,colors[paintOf(s.owner)],dark[paintOf(s.owner)],1.3)
      c.restore()
      label(String(s.power),head.x,head.y-19,15,dark[paintOf(s.owner)])
      continue
    }
    const tail=along(head,s.aim+Math.PI,Math.min(42,distance(head,prev)+19))
    path([head.x,head.y,tail.x,tail.y],'',colors[paintOf(s.owner)]+'55',r)
    circle(head.x,head.y,r,colors[paintOf(s.owner)],dark[paintOf(s.owner)],2)
    if(s.blast)circle(head.x,head.y,r*.6,'#ffbf35')
    if(s.bounces)circle(head.x,head.y,r+2,'','#59e2ce',1.8)
    circle(head.x-1,head.y-1,r*.32,'white')
  }
  particles(dt)
  for(const h of w.heroes)if(!h.dead&&visible(h.p,h.giant?150:70)){
    const p=smooth(h,fraction)
    if(h.id===w.focus){
      c.save();c.setLineDash([16,10]);c.lineDashOffset=t*30
      circle(p.x,p.y,size(h)+22,'#e2553e14','#e2553e',4)
      c.restore()
    }
    robot(h,w,t,p)
  }
  const pointer=(goal:Point,tone:string,big=1,near=Infinity)=>{
    const dir=angle(camera,goal)
    const pad=Math.sin(dir)>0?Math.min(height*.26,165):Math.min(height*.18,100)
    const limit=Math.min((a-35/zoom)/Math.abs(Math.cos(dir)),(b-pad/zoom)/Math.abs(Math.sin(dir)))
    if(distance(camera,goal)>limit){
      const p=along(camera,dir,Math.min(limit,near))
      c.save();c.translate(p.x,p.y);c.rotate(dir);c.scale(big,big)
      path([14,0,-9,-12,-4,0,-9,12],tone,'white',3);c.restore()
    }
  }
  if(!w.range&&!w.duel)pointer(w.zone,w.control>=0?colors[w.control]:'#08b899')
  // His arrow goes around the hero. At the edge the corner panels would cover it.
  if(boss&&(!boss.dead||coming))pointer(boss.p,'#c8323a',1.5,Math.min(width,height)*.3/zoom)
  c.setTransform(ratio,0,0,ratio,0,0)
  if(touch)sticks(touch)
  if(showCursor&&(!mouse.moved||keyboardAim!==null||stick!=null)){
    c.translate(reticle.x,reticle.y)
    circle(0,0,11,'#ffffff55','white',4)
    circle(0,0,11,'',ink,2)
    for(let i=0;i<4;i++){c.rotate(Math.PI/2);path([0,8,0,15],'',ink,2.5)}
    circle(0,0,2.5,colors[0])
  }
  if(!w.lab)minimap(w)
}
