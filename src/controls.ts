import type { Input } from './abilities.ts'
import {along,type Point} from './map.ts'
import {Touch} from './touch.ts'

export const defaults=['KeyW','KeyA','KeyS','KeyD','Mouse0','Space','KeyF',
  'ArrowUp','ArrowLeft','ArrowDown','ArrowRight']
export const actions=['Вверх','Влево','Вниз','Вправо','Залп','Навык','Залп (доп.)',
  'Огонь ↑','Огонь ←','Огонь ↓','Огонь →']

// Keep presses shorter than a simulation tick. Only a fresh tap near the
// end of a cooldown may reserve one shot, never a released held trigger.
export class Controls {
  bindings=[...defaults]
  held=new Set<string>()
  taps=new Set<string>()
  buffered:number|null=null
  keyboardAim:number|null=null
  touch=new Touch()
  pointers=new Map<number,string>()
  cancelHeld=false

  clear(){
    this.held.clear()
    this.taps.clear()
    this.buffered=null
    this.keyboardAim=null
    this.touch.clear()
    this.pointers.clear()
    this.cancelHeld=true
  }
  mouse(){
    this.keyboardAim=this.touch.aim=null
  }
  stick(id:number,p:Point,width:number,height:number,aim:number){
    const side=this.touch.start(id,p,width,height,this.keyboardAim??aim)
    if(side==='right'){
      this.keyboardAim=null
      this.button(id,'ShootButton')
    }
    return side
  }
  move(id:number,p:Point){
    if(this.touch.right?.id===id)this.keyboardAim=null
    this.touch.move(id,p)
  }
  button(id:number,code:string){
    this.pointers.set(id,code)
    this.press(code)
  }
  up(id:number){
    this.touch.end(id)
    const code=this.pointers.get(id)
    this.pointers.delete(id)
    if(code&&![...this.pointers.values()].includes(code))this.release(code)
  }
  press(code:string){
    this.held.add(code)
    this.taps.add(code)
  }
  release(code:string){this.held.delete(code)}
  // Held movement for previews. Taps stay for the next step.
  direction(){
    const down=(i:number)=>Number(this.held.has(this.bindings[i]))
    return this.motion(down(3)-down(1),down(2)-down(0))
  }
  motion(x:number,y:number){
    const s=this.touch.left
    return s&&(s.x||s.y)?{x:s.x,y:s.y}:{x,y}
  }
  sample(pointer:number,cool:number,dead:boolean,hero?:Point,cursor?:Point):Input {
    const active=(code:string)=>this.held.has(code)||this.taps.has(code)
    const down=(i:number)=>Number(active(this.bindings[i]))
    const dx=down(10)-down(8),dy=down(9)-down(7)
    const arrows=!!(dx||dy)
    const firing=!!(arrows||down(4)||down(6)||active('ShootButton'))
    const fresh=[4,6,7,8,9,10].some(i=>this.taps.has(this.bindings[i]))||this.taps.has('ShootButton')
    if(arrows){
      this.keyboardAim=Math.atan2(dy,dx)
      this.touch.aim=null
    }
    const direction=this.keyboardAim??this.touch.aim??pointer
    if(dead)this.buffered=null
    else if(firing&&fresh&&cool>1&&cool<=10)this.buffered=direction
    const queued=this.buffered!==null&&cool<=1
    const input:Input={
      ...this.motion(down(3)-down(1),down(2)-down(0)),
      aim:queued&&!firing?this.buffered!:direction,
      fire:!dead&&(firing||queued),dash:!!down(5)||active('DashButton')
    }
    if(hero)input.cursor=this.keyboardAim!==null?along(hero,input.aim,320):
      this.touch.aim!==null?along(hero,input.aim,this.touch.reach):cursor
    if(this.cancelHeld){input.cancelHeld=true;this.cancelHeld=false}
    if(queued)this.buffered=null
    this.taps.clear()
    return input
  }
}
