import test from 'node:test'
import assert from 'node:assert/strict'
import {challenges} from '../src/challenges.ts'
import {grade,Run} from '../src/challenge.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {distance,R,valid} from '../src/map.ts'
import {solutions} from '../server/solutions.ts'

test('курс и учительские решения совпадают по id',()=>{
  const ids=challenges.map(c=>c.id)
  assert.equal(ids.length,16)
  assert.equal(new Set(ids).size,ids.length)
  assert.deepEqual(Object.keys(solutions).sort(),ids.sort())
  assert.deepEqual([...new Set(challenges.map(c=>c.level))],[1,2,3])
  for(const [i,c] of challenges.entries()){
    if(i)assert.ok(challenges[i-1].level<=c.level,c.id)
    assert.ok(c.title.length<=28&&c.topic.length<=45,c.id)
    for(const text of [c.title,c.topic,c.story,c.hint,solutions[c.id].note])assert.ok(text.trim(),c.id)
    assert.ok(c.scenes.length>=2&&c.scenes.length<=3,c.id)
    const layouts=c.scenes.map(({hero,targets,keys})=>JSON.stringify([hero,targets,keys]))
    assert.equal(new Set(layouts).size,c.scenes.length,c.id)
  }
})

// The stage centres the camera on the starting positions and reach circles.
// Include moving bodies throughout playback, excluding unused targets parked off screen.
function checkScene(c,scene){
  const label=c.id+' / '+scene.name
  assert.ok(scene.duration>0&&scene.duration<=6000,label)
  const actors=[0,...Object.keys(scene.targets).map(Number)]
  const points=[scene.hero,...Object.values(scene.targets)]
  for(const [i,p] of points.entries()){
    assert.ok(valid(p),label+' '+JSON.stringify(p))
    for(const q of points.slice(0,i))assert.ok(distance(p,q)>2*R,label)
  }
  for(const goal of scene.goals){
    if('target' in goal)assert.ok(scene.targets[goal.target],label)
    if(goal.kind==='reach'){
      assert.ok(valid(goal.p,goal.radius),label)
      points.push(goal.p)
    }
  }
  const center=axis=>{
    const values=points.map(p=>p[axis])
    return (Math.min(...values)+Math.max(...values))/2
  }
  const x=center('x'),y=center('y')
  const visible=(p,r)=>assert.ok(Math.abs(p.x-x)+r<=450&&Math.abs(p.y-y)+r<=280,label)
  for(const goal of scene.goals)if(goal.kind==='reach')visible(goal.p,goal.radius)
  const radii=actors.map(id=>scene.goals.some(g=>g.kind==='spare'&&g.target===id)?40:R)
  points.slice(0,actors.length).forEach((p,i)=>visible(p,radii[i]))
  for(const [i,key] of scene.keys.entries()){
    assert.ok(key.t>=0&&key.t<scene.duration&&(!i||scene.keys[i-1].t<=key.t),label)
    if(key.cursor)visible(key.cursor,0)
  }
  for(const source of [c.starter,solutions[c.id].source]){
    const run=new Run(compile(source),scene)
    while(!run.done){
      run.step()
      actors.forEach((id,i)=>visible(run.world.heroes[id].p,radii[i]))
    }
  }
}

// Perturb one integer literal at a time. Rounding ±5% leaves small counts like 2 unchanged.
function variations(source){
  const variants=[]
  for(const {0:value,index} of source.matchAll(/\b\d+\b/g)){
    for(const factor of [.95,1.05]){
      const n=Math.round(Number(value)*factor)
      if(n!==Number(value))variants.push(source.slice(0,index)+n+source.slice(index+value.length))
    }
  }
  return variants
}

for(const c of challenges){
  test(c.id+' · сцены, заготовка, три звезды и запас ±5%',()=>{
    for(const scene of c.scenes)checkScene(c,scene)
    const starter=grade(c.starter,c)
    assert.equal(starter.error,'')
    assert.equal(starter.passed,0)
    assert.equal(starter.stars,0)
    const {source}=solutions[c.id],report=grade(source,c)
    assert.equal(report.error,'')
    assert.equal(report.stars,3,JSON.stringify(report.scenes))
    const variants=variations(source)
    const passed=variants.filter(s=>{
      const r=grade(s,c)
      return r.stars>=1&&!r.error
    })
    assert.ok(passed.length>variants.length/2,passed.length+' / '+variants.length)
  })
}

test('эталоны и заготовки не решают чужие задачи',()=>{
  const exceptions=[]
  const actual=[]
  for(const task of challenges)for(const other of challenges){
    if(task===other)continue
    for(const [kind,source] of [['эталон',solutions[other.id].source],['старт',other.starter]]){
      if(grade(source,task).ok)actual.push([kind,other.id,task.id])
    }
  }
  assert.deepEqual(actual.sort(),exceptions.sort())
})

test('только три примера Lab попадают в обе мишени первого урока на одну звезду',()=>{
  const exceptions=[
    ['Мина','first-shot',1],
    ['Самонаведение','first-shot',1],
    ['Перехватчик','first-shot',1]
  ]
  const actual=[]
  for(const [name,source] of samples)for(const [i,c] of challenges.entries()){
    const r=grade(source,c)
    if(i>=6)assert.ok(r.stars<3,name+' / '+c.id)
    if(r.ok)actual.push([name,c.id,r.stars])
  }
  assert.deepEqual(actual.sort(),exceptions.sort())
})
