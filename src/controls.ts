import type { Input } from './abilities.ts'
import {along,type Point} from './map.ts'
import {Touch} from './touch.ts'

export const defaults=['KeyW','KeyA','KeyS','KeyD','Mouse0','Space','KeyF',
  'ArrowUp','ArrowLeft','ArrowDown','ArrowRight','KeyE']
// Keys a player may choose. Tab, Escape and Enter keep their own meaning.
export const assignable=/^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|Arrow(Up|Down|Right|Left))$/
export const actions=['Вверх','Влево','Вниз','Вправо','Залп','Навык','Залп (доп.)',
  'Огонь ↑','Огонь ←','Огонь ↓','Огонь →','Кнопка E (Lab)']

// Keep presses shorter than a simulation tick. Only a fresh tap near the
// end of a cooldown may reserve one shot, never a released held trigger.
// The deflection, in units of the cursor, and the steps after which the aiming thumb fires.
const AIMED=120,PATIENCE=9
export class Controls {
  bindings=[...defaults]
  held=new Set<string>()
  taps=new Set<string>()
  buffered:number|null=null
  keyboardAim:number|null=null
  touch=new Touch()
  pointers=new Map<number,string>()
  cancelHeld=false
  // A thumb on the aiming side that has not shown a direction yet.
  waiting?:{id:number,steps:number}
  // Released and pressed again since the last step. The release must not get lost.
  lifted=new Set<string>()
  again=new Set<string>()

  clear(){
    this.held.clear()
    this.taps.clear()
    this.buffered=null
    this.keyboardAim=null
    this.touch.clear()
    this.pointers.clear()
    this.waiting=undefined
    this.lifted.clear();this.again.clear()
    this.cancelHeld=true
  }
  mouse(){
    this.keyboardAim=this.touch.aim=null
  }
  stick(id:number,p:Point,width:number,height:number,aim:number){
    const side=this.touch.start(id,p,width,height,this.keyboardAim??aim)
    if(side==='right'){
      this.keyboardAim=null
      // A shot at the first touch would fly where the last one went.
      // With the button already down the thumb only takes the fire over.
      if(this.held.has('ShootButton'))this.pointers.set(id,'ShootButton')
      else this.waiting={id,steps:0}
    }
    return side
  }
  move(id:number,p:Point){
    if(this.touch.right?.id===id)this.keyboardAim=null
    this.touch.move(id,p)
    if(this.waiting?.id===id&&this.touch.reach>=AIMED)this.fire()
  }
  fire(){
    const {id}=this.waiting!
    this.waiting=undefined
    this.button(id,'ShootButton')
  }
  button(id:number,code:string){
    this.pointers.set(id,code)
    this.press(code)
  }
  up(id:number){
    this.touch.end(id)
    // A quick tap repeats the last direction.
    if(this.waiting?.id===id){
      this.waiting=undefined
      this.press('ShootButton');this.release('ShootButton')
    }
    const code=this.pointers.get(id)
    this.pointers.delete(id)
    if(code&&![...this.pointers.values()].includes(code))this.release(code)
  }
  press(code:string){
    if(this.lifted.has(code))this.again.add(code)
    this.held.add(code)
    this.taps.add(code)
  }
  release(code:string){
    // A press the last step has not seen is still a single tap.
    if(this.held.delete(code)&&!this.taps.has(code))this.lifted.add(code)
  }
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
    if(this.waiting&&++this.waiting.steps>PATIENCE)this.fire()
    const active=(code:string)=>!this.again.has(code)&&(this.held.has(code)||this.taps.has(code))
    const down=(i:number)=>Number(active(this.bindings[i]))
    const dx=down(10)-down(8),dy=down(9)-down(7)
    const arrows=!!(dx||dy)
    const firing=!!(arrows||down(4)||down(6)||active('ShootButton'))
    const tapped=(code:string)=>this.taps.has(code)&&!this.again.has(code)
    const fresh=[4,6,7,8,9,10].some(i=>tapped(this.bindings[i]))||tapped('ShootButton')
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
    if(down(11)||active('ExtraButton'))input.extra=true
    if(hero)input.cursor=this.keyboardAim!==null?along(hero,input.aim,320):
      this.touch.aim!==null?along(hero,input.aim,this.touch.reach):cursor
    if(this.cancelHeld){input.cancelHeld=true;this.cancelHeld=false}
    if(queued)this.buffered=null
    // The second press comes one step later, even if it was short.
    this.taps=new Set(this.again)
    this.again.clear();this.lifted.clear()
    return input
  }
}
