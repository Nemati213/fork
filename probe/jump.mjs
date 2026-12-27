// node probe/jump.mjs. Frame numbers are simulation steps, including the hit.
import assert from 'node:assert/strict'
import {create,labState,step} from '../src/world.ts'
import {idle,HZ,kits} from '../src/abilities.ts'
import {JUMP_WAIT} from '../src/lab.ts'
import {rechecks} from './duels.mjs'
import {compile} from '../src/lab-compiler.ts'

function lane(gap,left,right,x=0){
  const w=create(kits[0],'free',2)
  w.crates=[];w.gems=[];w.codes={}
  for(const [id,h] of w.heroes.entries()){
    h.p=h.prev={x:x+id*gap,y:165}
    const code=id?right:left
    if(code)w.codes[id]=labState(typeof code==='string'?compile(code):code)
  }
  return w
}

// Keep the destination 42 from the target. A shot at 900 hits in its first step.
// A stopped round gives a second cue. Time that from the first still frame.
function ambush(speed,travel,wait,power){
  const gap=speed*travel/HZ+42
  const w=lane(gap,`let a, b
on.press("Space", () => { a = projectile.create({speed: ${speed}, energy: 6}) })
${wait?'on.tick("Space", p => { if (p.age >= '+Math.floor(travel*1000/HZ)+') p.stop() })':''}
on.release("Space", () => self.jump(a))
on.press("LMB", () => { b = projectile.create({speed: 900, energy: ${power}}) })`)
  let launch,stop,jump,hit
  for(let t=0;t<=travel+wait;t++){
    const go=t===travel+wait
    step(w,[{...idle,dash:!go,fire:go},idle])
    if(w.shots[0]?.handle==='a'){
      launch??=w.tick
      if(!w.shots[0].speed)stop??=w.tick
    }
    if(w.effects.some(e=>e.kind==='jump'))jump=w.tick
    if(w.heroes[1].hp<100)hit=w.tick
  }
  if((wait||travel)<JUMP_WAIT){
    assert.ok(!jump&&w.codes[0].error)
    assert.ok(w.heroes[1].hp>=94) // The moving pearl itself can still hit.
    return {gap,travel,wait,refused:true,damage:100-w.heroes[1].hp}
  }
  assert.ok(jump&&hit===jump&&(!wait||stop),JSON.stringify({speed,travel,wait,power,error:w.codes[0].error}))
  return {gap,damage:100-w.heroes[1].hp,launch:hit-launch,stop:stop&&hit-stop,arrival:hit-jump}
}

for(const args of [[900,4,0,80],[900,8,0,70],[800,9,0,70],[900,10,0,61],[900,8,1,70],[900,8,9,70],[900,8,15,70],[480,15,0,70]])
  console.log(ambush(...args))

// Identical full wallets, regeneration, walking and chase. No counterfire.
// The runner starts preparing immediately, then spends on every cooldown.
// The lane ends at a wall. Keep chasing there until death or the duel limit.
function chase(load,gap,mode){
  const jump=mode==='jump',dash=mode==='dash'
  const code=jump?`let a
on.press("Space", () => { a = projectile.create({speed: 900, energy: 1}) })
on.release("Space", () => self.jump(a))`:dash?'on.press("Space", () => self.dash("aim", 154))':undefined
  const w=lane(gap,load.program,code,-900),[hunter,runner]=w.heroes
  let last=-10,moves=0
  while(!runner.dead&&w.tick<8*HZ){
    const fire=hunter.energy>=load.genes.energy&&w.tick-last>=10
    if(fire)last=w.tick
    const a=w.shots.find(s=>s.owner===1)
    const use=dash?runner.dashCool<=1:jump&&(a?w.tick+1-a.born<15:runner.dashCool<=16)
    step(w,[{...idle,x:Number(runner.p.x-hunter.p.x>100),fire},{...idle,x:1,dash:use}])
    moves+=w.effects.filter(e=>e.id===1&&(e.kind==='jump'||e.kind==='dash')).length
  }
  return {frames:w.tick,moves,alive:!runner.dead}
}

// A shield on the beacon spends its own power and disappears at takeoff.
// A separate shield deployed on arrival can take the second shot.
function chain(replace){
  const w=lane(300,`let a, b
on.press("Space", () => {
  a = projectile.create({speed: 600, energy: 50})
  a.field(60, "absorb")
})
on.tick("Space", p => { if (p.age >= 200) p.stop() })
on.release("Space", () => {
  self.jump(a)
  ${replace?'b = projectile.create({speed: 80, energy: 45}); b.stop(); b.field(60, "absorb")':''}
})`,`let c
on.press("LMB", () => { c = projectile.create({speed: 900, energy: 40}) })`)
  let jumps=0
  for(let t=0;t<42;t++){
    step(w,[{...idle,dash:t<32},{...idle,aim:Math.PI,fire:t===10||t===25}])
    if(w.effects.some(e=>e.kind==='jump'))jumps++
  }
  const {blocked,used,error}=w.codes[0]
  assert.equal(jumps,1,error)
  assert.equal(blocked,replace?80:40)
  assert.equal(w.heroes[0].hp,replace?100:60)
  return {replace,jumps,blocked,used,hp:w.heroes[0].hp}
}
console.log(chain(false),chain(true))
for(const load of rechecks.filter(l=>['Mirror60','RushFuse','Guard','Pull60'].includes(l.name)))
  for(const gap of [150,260,380,500])
    console.log(load.name,gap,...['walk','dash','jump'].map(mode=>chase(load,gap,mode)))
