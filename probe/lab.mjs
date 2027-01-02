// The same abilities written in Python and in the Lab editor must become the same
// program and play the same battle. Runs only the bundled Python examples.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {compile,samples} from '../src/lab-compiler.ts'
import {readProgram} from '../src/lab.ts'
import {idle,HZ} from '../src/abilities.ts'
import {bots,createBattle,step} from '../src/world.ts'

const file=fileURLToPath(new URL('./lab_examples.py',import.meta.url))
const built=JSON.parse(execFileSync(process.env.PYTHON??'python',['-B',file],{encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}}))
const plain=program=>program.ops.map(({line,...op})=>op)
function play(program){
  const w=createBattle(program),log=[]
  for(let i=0;i<HZ*30;i++){
    const me=w.heroes[0].p
    step(w,{...bots(w),0:{...idle,x:Math.cos(i/90),y:Math.sin(i/70),aim:i/40,fire:i%50<25,dash:i%90<4,extra:i%70<20,
      cursor:{x:me.x+300*Math.cos(i/40),y:me.y+300*Math.sin(i/40)}}})
    if(i%30===0)log.push([w.heroes.map(h=>[h.p.x,h.p.y,h.hp,h.energy,h.score]),w.shots.map(s=>[s.p.x,s.p.y,s.power])])
  }
  return log
}
for(const [name,data] of Object.entries(built)){
  const source=samples.find(([n])=>n===name)?.[1]
  assert.ok(source,name)
  const python=readProgram(data),js=compile(source)
  assert.equal(typeof python,'object',name+': '+python)
  assert.deepEqual(plain(python),plain(js),name)
  assert.deepEqual(play(python),play(js),name)
  console.log('ok',name,'·',js.ops.length,'команд, 30 секунд боя совпали')
}
// A second age condition would silently replace the first one.
const nested=`from fork_lab import Program
game = Program()
@game.hit()
def hit(p):
    with p.after(1000):
        with p.after(100):
            p.poison(10)
`
assert.throws(()=>execFileSync(process.env.PYTHON??'python',['-B','-c',nested],
  {cwd:fileURLToPath(new URL('.',import.meta.url)),encoding:'utf8',stdio:'pipe',env:{...process.env,PYTHONUTF8:'1'}}),/Условие уже задано снаружи/)
