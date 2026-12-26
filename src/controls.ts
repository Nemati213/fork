import type { Input } from './abilities.ts'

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

  clear(){
    this.held.clear()
    this.taps.clear()
    this.buffered=null
    this.keyboardAim=null
  }
  press(code:string){
    this.held.add(code)
    this.taps.add(code)
  }
  release(code:string){this.held.delete(code)}
  // Held movement for previews. Taps stay for the next step.
  direction(){
    const down=(i:number)=>Number(this.held.has(this.bindings[i]))
    return {x:down(3)-down(1),y:down(2)-down(0)}
  }

  sample(pointer:number,cool:number,dead:boolean):Input {
    const active=(code:string)=>this.held.has(code)||this.taps.has(code)
    const down=(i:number)=>Number(active(this.bindings[i]))
    const dx=down(10)-down(8),dy=down(9)-down(7)
    const arrows=!!(dx||dy)
    const firing=!!(arrows||down(4)||down(6)||active('ShootButton'))
    const fresh=[4,6,7,8,9,10].some(i=>this.taps.has(this.bindings[i]))||this.taps.has('ShootButton')
    if(arrows)this.keyboardAim=Math.atan2(dy,dx)
    const direction=this.keyboardAim??pointer
    if(dead)this.buffered=null
    else if(firing&&fresh&&cool>1&&cool<=10)this.buffered=direction
    const queued=this.buffered!==null&&cool<=1
    const input={
      x:down(3)-down(1),y:down(2)-down(0),
      aim:queued&&!firing?this.buffered!:direction,
      fire:!dead&&(firing||queued),dash:!!down(5)||active('DashButton')
    }
    if(queued)this.buffered=null
    this.taps.clear()
    return input
  }
}
