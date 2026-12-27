import test from 'node:test'
import assert from 'node:assert/strict'
import {Journal} from '../src/journal.ts'
import {create,createLab,step,bots} from '../src/world.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {idle,HZ} from '../src/abilities.ts'

test('a sitting keeps the first moments, totals and time per screen',()=>{
  const j=new Journal(),w=create()
  const [me,foe]=w.heroes
  for(const h of w.heroes.slice(2))h.dead=9999
  me.p={x:-20,y:40};foe.p={x:120,y:40}
  j.note('Первое нажатие',2)
  let t=0
  for(;t<HZ*20&&!me.kills;t++){
    foe.hp=Math.min(foe.hp,60)
    step(w,{0:{...idle,fire:true}})
    j.feed(w,3+t/HZ)
  }
  assert.equal(me.kills,1)
  w.shots=[{owner:1,p:me.p,aim:0,power:100,life:5}]
  step(w,{})
  j.feed(w,65)
  j.note('Сборка изменена',70);j.note('Сборка изменена',90)
  j.spend('бой',61);j.spend('бой',5);j.spend('пауза',.2)
  const text=j.report()
  assert.match(text,/^0:02  Первое нажатие\n0:03  Первый выстрел\n0:0\d  Первое попадание\n0:0\d  Первая победа\n1:05  Первая гибель\n/)
  assert.match(text,/1:10  Сборка изменена\n1:30  Сборка изменена \(2\)/)
  assert.match(text,/Побед 1, гибелей 1\nВремя: бой 1:06$/)
})
test('shots of others and broken crates are not the player\'s achievements',()=>{
  const j=new Journal(),w=create()
  w.heroes[0].p={x:1900,y:-1400}
  for(let i=0;i<HZ*20;i++){
    step(w,bots(w))
    j.feed(w,i/HZ)
  }
  assert.ok(w.crates.some(b=>b.wait)||w.heroes.some(h=>h.kills))
  assert.ok(j.lines.every(l=>l.what==='Первая гибель'))
})
test('a Lab program counts as a shot, and a long evening stays short',()=>{
  const j=new Journal(),w=createLab(compile(samples[0][1]))
  step(w,{0:{...idle,fire:true,cursor:{x:0,y:0}}})
  j.feed(w,1)
  assert.equal(j.lines[0].what,'Первый выстрел')
  for(let i=0;i<500;i++)j.note('Раунд доигран',i)
  assert.equal(j.lines.length,80)
  assert.equal(j.counts.get('Раунд доигран'),500)
})
