import test from 'node:test'
import assert from 'node:assert/strict'
import {company,compile,lineup,OWN,starter,rivals,samples as bundled} from '../src/lab-compiler.ts'
import {choices,kind} from '../src/answers.ts'
import {bots,createBattle,step} from '../src/world.ts'
import {HZ} from '../src/abilities.ts'

const rocket=compile(starter)

test('every battle gets five openers of different kinds, and each of them can fight',()=>{
  const names=new Set(),strong=['Снайпер','Воронка','Зеркальный щит'],fought=new Set()
  for(let n=0;n<40;n++){
    let seed=n*7919+1
    const five=lineup(()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)),pool=rivals(five)
    assert.equal(five.length,5)
    assert.equal(new Set(pool.slice(0,5).map(r=>kind(r.program))).size,5)
    assert.deepEqual(pool.slice(0,5).map(r=>r.name),five)
    // Every answer stays within reach whoever opens the battle.
    for(const name of Object.values(choices).flat())assert.equal(pool.filter(r=>r.name===name).length,1)
    assert.ok(!five.some(name=>strong.includes(name)))
    five.forEach(name=>names.add(name))
    if(five.every(name=>fought.has(name)))continue
    const w=createBattle(rocket,pool)
    for(let t=0;t<20*HZ;t++){
      step(w,bots(w))
      for(const e of w.effects)if(e.kind==='hit')for(const [id] of e.parts)if(w.rivals[id])fought.add(w.rivals[id])
    }
  }
  assert.equal(names.size,12)
  assert.deepEqual([...names].filter(name=>!fought.has(name)),[])
})

test('an own saved program joins the battle and no answer is lost',()=>{
  const own=[{name:'Мина',source:bundled.find(([n])=>n==='Клещи')[1]},{name:'Сломана',source:'let'}]
  for(let n=0;n<12;n++){
    const pool=company(own,()=>(n+.5)/12),w=createBattle(rocket,pool)
    assert.equal(w.rivals[2],'Мина'+OWN)
    assert.deepEqual(w.codes[2].program,compile(own[0].source))
    // The page opens this very text, whatever is saved under the name by then.
    assert.equal(w.pool.find(r=>r.name===w.rivals[2]).source,own[0].source)
    assert.equal(new Set(pool.map(r=>r.name)).size,pool.length)
    for(const name of Object.values(choices).flat())assert.ok(pool.some(r=>r.name===name),name)
    assert.equal(new Set(Object.values(w.rivals)).size,5)
  }
  // Nothing saved or nothing that still compiles: the usual company.
  for(const none of [[],[own[1]]])assert.ok(company(none).every(r=>!r.name.endsWith(OWN)))
})
