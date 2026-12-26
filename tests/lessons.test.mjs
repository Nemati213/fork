import test from 'node:test'
import assert from 'node:assert/strict'
import {lessons,missing} from '../src/class/lessons.ts'
import {challenges} from '../src/challenges.ts'

test('lesson plans cover the whole course once and in order',()=>{
  assert.deepEqual(lessons.flatMap(l=>l.tasks),challenges.map(c=>c.id))
  assert.deepEqual(missing(lessons[0].tasks,[{id:'lead'}]),['first-shot','fork','release'])
})
