import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {samples} from '../src/lab-compiler.ts'
import {part,PARTS,replays} from './replays.mjs'

replays(0)

test('the parts cover every program and every part has its file',()=>{
  const all=Array.from({length:PARTS},(_,n)=>part(n)).flat()
  assert.equal(new Set(all).size,samples.length)
  for(let n=1;n<=PARTS;n++)assert.ok(existsSync(new URL('./replays-'+n+'.test.mjs',import.meta.url)))
})
