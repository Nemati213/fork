import test from 'node:test'
import assert from 'node:assert/strict'
import {Controls,defaults} from '../src/controls.ts'
import {loadSettings,readSettings,SETTINGS_KEY,storeSettings,switched,turned} from '../src/settings.ts'

const fresh={keys:defaults,sound:true,volume:100}
const store=new Map()
globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>{store.set(k,v)}}

test('keys and sound come back after a reload and drive the hero',()=>{
  assert.deepEqual(loadSettings(),fresh)
  const keys=defaults.with(0,'KeyI').with(5,'ShiftLeft')
  storeSettings({keys,sound:false,volume:35})
  const again=loadSettings()
  assert.deepEqual(again,{keys,sound:false,volume:35})
  const c=new Controls()
  c.bindings.splice(0,c.bindings.length,...again.keys)
  c.press('KeyI');c.press('ShiftLeft')
  const input=c.sample(0,0,false)
  assert.deepEqual([input.y,input.dash],[-1,true])
})

test('damaged settings give the standard ones, field by field',()=>{
  for(const raw of [null,'','{','null','5','[]','"x"','x'.repeat(3000)])assert.deepEqual(readSettings(raw),fresh,String(raw).slice(0,9))
  const read=value=>readSettings(JSON.stringify(value))
  for(const keys of [5,[],defaults.slice(2),defaults.with(0,'KeyS'),defaults.with(0,'Escape'),defaults.with(0,'Tab'),defaults.with(0,7),defaults.with(0,'KeyWW')])
    assert.deepEqual(read({keys,sound:false,volume:40}),{keys:defaults,sound:false,volume:40},JSON.stringify(keys))
  for(const volume of [-5,101,2.5,'40',null])assert.deepEqual(read({sound:'no',volume}),fresh)
  // The list of defaults itself must never be handed out for changes.
  loadSettings().keys[0]='KeyX'
  assert.equal(readSettings(null).keys[0],'KeyW')
})

test('a browser that forbids storage changes nothing in the game',()=>{
  const {localStorage}=globalThis
  globalThis.localStorage={getItem(){throw new Error('no')},setItem(){throw new Error('no')}}
  storeSettings(fresh)
  assert.deepEqual(loadSettings(),fresh)
  globalThis.localStorage=localStorage
  assert.ok(store.has(SETTINGS_KEY))
})

test('the button and the slider of the sound agree',()=>{
  assert.deepEqual(switched({...fresh,volume:30}),{...fresh,sound:false,volume:30})
  assert.deepEqual(switched({...fresh,sound:false,volume:30}),{...fresh,volume:30})
  const silent=turned(fresh,0)
  assert.equal(silent.sound,false)
  assert.deepEqual(switched(silent),fresh)
  assert.equal(turned({...fresh,sound:false},20).sound,true)
})
