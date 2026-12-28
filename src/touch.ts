import type { Point } from './map.ts'

type Stick={id:number,origin:Point,radius:number,x:number,y:number}

// Only the drawing is inset from the HUD. Measure motion from the actual touch.
export function ring(s:Stick,left:boolean,width:number,height:number,lab:boolean){
  const top=Math.min(height*.35,lab?94:110)
  const bottom=Math.min(height*.34,lab?64:130)
  const r=Math.min(s.radius,width/9,(height-top-bottom)/2.6)
  const edge=r*1.25
  const x=Math.max((left?0:width/2)+edge,Math.min((left?width/2:width)-edge,s.origin.x))
  const y=Math.max(top+edge,Math.min(height-bottom-edge,s.origin.y))
  return {x,y,r}
}

export class Touch {
  left?:Stick
  right?:Stick
  aim:number|null=null
  reach=0

  start(id:number,p:Point,width:number,height:number,aim:number){
    const side=p.x<width/2?'left':'right'
    if(this[side]||this.left?.id===id||this.right?.id===id)return
    const radius=Math.min(56,width/9,height/9)
    this[side]={id,origin:p,radius,x:0,y:0}
    if(side==='right'){
      this.aim??=aim
      this.reach=0
    }
    return side
  }
  move(id:number,p:Point){
    const s=this.left?.id===id?this.left:this.right?.id===id?this.right:undefined
    if(!s)return
    const dx=p.x-s.origin.x,dy=p.y-s.origin.y,d=Math.hypot(dx,dy)
    const dead=s.radius*.12
    const amount=Math.max(0,Math.min(1,(d-dead)/(s.radius-dead)))
    s.x=amount?dx/d*amount:0
    s.y=amount?dy/d*amount:0
    if(s===this.right){
      if(amount)this.aim=Math.atan2(dy,dx)
      this.reach=320*amount
    }
  }
  end(id:number){
    if(this.left?.id===id)this.left=undefined
    if(this.right?.id===id)this.right=undefined
  }
  clear(){
    this.left=this.right=undefined
    this.aim=null
    this.reach=0
  }
}
