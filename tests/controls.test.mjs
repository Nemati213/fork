import test from 'node:test'
import assert from 'node:assert/strict'
import {Controls} from '../src/controls.ts'
import {create,step} from '../src/world.ts'
import {idle,kits} from '../src/abilities.ts'

test('short tap before cooldown fires once, in the requested direction',()=>{
  const c=new Controls(), w=create(kits[0],'range')
  const me=w.heroes[0]
  me.cool=9
  c.press('Mouse0')
  c.release('Mouse0')
  for(let i=0;i<10;i++){
    step(w,{0:c.sample(i?2:0,me.cool,false)})
    assert.equal(w.shots.length,i<8?0:3)
  }
  assert.equal(w.shots[1].aim,0)
  assert.equal(c.sample(2,0,false).fire,false)
})

test('releasing held fire, death or pause cancels unintended repeats',()=>{
  const c=new Controls()
  c.press('KeyF')
  assert.equal(c.sample(0,0,false).fire,true)
  c.sample(0,4,false)
  c.release('KeyF')
  assert.equal(c.sample(0,1,false).fire,false)
  for(const clear of [()=>c.clear(),()=>c.sample(0,2,true)]){
    c.press('KeyF');c.release('KeyF')
    c.sample(0,4,false)
    clear()
    assert.equal(c.sample(0,0,false).fire,false)
  }
})

test('keyboard firing is independent of movement, including diagonal taps',()=>{
  const c=new Controls()
  for(const key of ['KeyA','ArrowUp','ArrowRight'])c.press(key)
  c.release('ArrowUp')
  assert.deepEqual(c.sample(0,0,false),{...idle,x:-1,fire:true,aim:-Math.PI/4})
  assert.equal(c.sample(2,0,false).aim,0)
  c.release('ArrowRight')
  assert.equal(c.sample(2,0,false).fire,false)
})

test('rejected dash does not interrupt normal movement',()=>{
  const w=create()
  const me=w.heroes[0]
  me.dashCool=13
  const x=me.p.x
  step(w,{0:{...idle,x:1,dash:true}})
  assert.ok(me.p.x>x&&me.p.x<x+5)
  assert.equal(me.energy,100)
  assert.equal(me.error,'Рывок заряжается')
})

test('a centered first volley hits the moving practice target',()=>{
  const w=create(kits[0],'range')
  for(let i=0;i<22;i++){
    step(w,{0:{...idle,fire:i===0},1:{...idle,y:.45}})
  }
  assert.ok(w.heroes[1].hp<100)
})

test('preview direction reads held keys and leaves taps for the next step',()=>{
  const c=new Controls()
  c.press('KeyA')
  assert.deepEqual(c.direction(),{x:-1,y:0})
  c.release('KeyA')
  assert.deepEqual(c.direction(),{x:0,y:0})
  assert.equal(c.sample(0,0,false).x,-1)
})
