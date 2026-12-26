import test from 'node:test'
import assert from 'node:assert/strict'
import {Recap} from '../src/recap.ts'
import {create,step} from '../src/world.ts'
import {idle,HZ} from '../src/abilities.ts'

const name=id=>['Вы','Viper','Pixel'][id]
const world=(tick,dead,...effects)=>({tick,effects,heroes:[{dead}]})
const hit=(...parts)=>({kind:'hit',id:0,p:{x:0,y:0},amount:parts.reduce((n,p)=>n+p[1],0),parts})
const burst={kind:'burst',id:0,p:{x:0,y:0},source:1}

test('a death names every recent attacker with the weapon of that moment',()=>{
  const r=new Recap(),weapon=id=>id===1?gun:'Финт'
  let gun='Комета'
  r.feed(world(10,0,hit([1,99])),name,weapon)
  r.feed(world(300,0,hit([1,42])),name,weapon)
  gun='Штурмовик'
  r.feed(world(330,0,hit([1,10],[2,8])),name,weapon)
  assert.equal(r.text,'')
  r.feed(world(360,108,hit([1,20]),burst),name,weapon)
  assert.equal(r.text,'За 1,0 с: Viper · Комета −42, Viper · Штурмовик −30, Pixel · Финт −8')
  r.feed(world(361,107),name,weapon)
  assert.match(r.text,/Комета/)
  r.feed(world(470,0),name,weapon)
  assert.equal(r.text,'')
  r.feed(world(480,108,hit([2,100]),burst),name,weapon)
  assert.equal(r.text,'Одним залпом: Pixel · Финт −100')
  // Another match counts its steps from the beginning.
  const fresh=new Recap()
  fresh.feed(world(5000,0,hit([1,40])),name,weapon)
  fresh.feed(world(300,108,hit([2,100]),burst),name,weapon)
  assert.equal(fresh.text,'Одним залпом: Pixel · Финт −100')
})

test('damage shares in a real fight add up to the lost health',()=>{
  const w=create(undefined,'round')
  for(const [id,x] of [[0,-145],[1,100],[2,-300]])w.heroes[id].p=w.heroes[id].prev={x,y:40}
  w.heroes[3].dead=1e6
  let lost=0
  for(let i=0;i<HZ*3;i++){
    const before=w.heroes[0].hp
    step(w,{1:{...idle,aim:Math.PI,fire:true},2:{...idle,aim:0,fire:true}})
    for(const e of w.effects)if(e.kind==='hit'&&!e.id){
      assert.equal(e.parts.reduce((n,p)=>n+p[1],0),e.amount)
      assert.ok(e.parts.every(([id])=>id===1||id===2))
      lost+=Math.min(before,e.amount)
    }
    if(w.heroes[0].dead)break
  }
  assert.equal(lost,100)
})
