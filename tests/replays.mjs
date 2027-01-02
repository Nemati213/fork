import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {idle,MAX_SHOTS,HZ} from '../src/abilities.ts'
import {bots,createBattle,step} from '../src/world.ts'

// The longest check of all. Test files run side by side, so each of the PARTS files
// next to this one takes every fourth program, and together they take them all.
export const PARTS=4
export const part=n=>samples.filter((_,i)=>i%PARTS===n)
export function replays(n){
  test('battles with every program replay exactly and respect quotas, part '+(n+1)+' of '+PARTS,()=>{
    for(const [name,code] of part(n)){
      const a=createBattle(compile(code)),b=createBattle(compile(code))
      for(let i=0;i<HZ*12;i++){
        const me=a.heroes[0].p
        const input={...idle,x:Math.cos(i/90),y:Math.sin(i/70),aim:i/40,fire:i%50<25,dash:i%90<4,...(i%70<20&&{extra:true}),
          cursor:{x:me.x+300*Math.cos(i/40),y:me.y+300*Math.sin(i/40)}}
        step(a,{...bots(a),0:input})
        if(i%7===0)b.heroes.reverse()
        step(b,{...bots(b),0:input})
        const mine=a.shots.filter(s=>!s.owner)
        assert.ok(mine.length<=MAX_SHOTS,name)
        assert.ok(a.heroes.every(h=>h.energy>=0&&h.energy<=100&&h.hp>=0),name)
      }
      assert.deepEqual(a,b,name)
    }
  })
}
