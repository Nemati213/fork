import {bearing,type Kit} from './abilities.ts'
import type {Point} from './map.ts'

type Context=CanvasRenderingContext2D
const ink='#23354e'
function box(c:Context,x:number,y:number,w:number,h:number,r:number,color:string,border=0){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill()
  if(border){c.strokeStyle=ink;c.lineWidth=border;c.stroke()}
}
function orb(c:Context,x:number,y:number,r:number,color:string,border=0){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill()
  if(border){c.lineWidth=border;c.strokeStyle=ink;c.stroke()}
}

export function drawDrone(c:Context,p:Point,aim:number,color:string){
  c.save();c.translate(p.x,p.y);c.rotate(aim)
  box(c,-8,-14,12,28,5,color,2)
  box(c,5,-4,12,8,2,'#bacce4',2)
  orb(c,0,0,10,'white',2.5)
  orb(c,0,0,7,color)
  orb(c,3,0,4,ink)
  orb(c,4,-1,1.8,'#fff')
  c.restore()
}

export function shell(c:Context,k:Kit,p:Point,a:number,color:string,dark:string,light:string,
  kick=0,blink=false,flash=false,scale=1){
  const body=flash?'#fff':color
  c.save();c.translate(p.x,p.y);c.scale(scale,scale);c.lineJoin='round'
  c.beginPath();c.ellipse(1,9,29,23,0,0,Math.PI*2);c.fillStyle='#29466d26';c.fill()
  c.save();c.rotate(a)
  for(const j of [-1,1]){
    box(c,-18,j*19-6,30,12,5,'#526780',3)
    box(c,-13,j*19-4,4,8,2,'#94abc3')
  }
  for(let n=0;n<k.count;n++){
    c.save()
    const slot=n-(k.count-1)/2
    const bearingRad=bearing(k,n)*Math.PI/180
    const yaw=k.layout==='fan'?Math.sign(slot)*Math.max(Math.abs(bearingRad),Math.abs(slot)*.24):bearingRad
    c.rotate(yaw)
    if(k.layout==='row')c.translate(0,slot*Math.min(11,39/Math.max(1,k.count-1)))
    c.translate(-kick*8,0)
    const r=Math.max(2.7,Math.min(k.radius*.91+1,19/k.count+1.4))
    const len=38+(k.speed-10)*.65+(n===(k.count-1)/2?3:0)
    box(c,8,-r,len-8,r*2,3,'#637993',2.3)
    box(c,13,-r+1,len-15,r*.56,2,'#bcd0ea')
    box(c,len-7,-r-1,8,2*r+2,2,k.blast?'#ff9b27':'#445672',2)
    box(c,len-6,-r+1,5,Math.min(r,4),1,k.bounce?'#44f5cc':'#a4b7ce')
    box(c,len-13,-r+1,4,2*r-2,1,body)
    if(k.split)box(c,len-18,-r+1,3,2*r-2,1,'#da9cff')
    if(kick>.2){
      c.translate(len+3,0);c.scale(kick,kick)
      c.beginPath()
      for(const [x,y] of [[0,-6],[16,-14],[12,-4],[30,0],[12,4],[16,14],[0,6]])c.lineTo(x,y)
      c.closePath();c.fillStyle='#fff7cd';c.fill();c.strokeStyle='#ffb027';c.lineWidth=2;c.stroke()
    }
    c.restore()
  }
  c.restore()
  orb(c,0,0,25,dark,3.5)
  orb(c,0,-2.5,22,body)
  c.beginPath();c.arc(0,-1,19,3.65,5.03);c.strokeStyle=light;c.lineWidth=4;c.stroke()
  c.translate(Math.cos(a)*7,Math.sin(a)*7);c.rotate(Math.sin(a)*Math.cos(a)*.35)
  box(c,-15,-9,30,18,8,'#1c2b43')
  for(const j of [-1,1])box(c,j*6-2.5,blink?0:-4,5,blink?2:8,3,'#f2feff')
  c.restore()
}
