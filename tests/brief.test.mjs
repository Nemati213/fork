import test from 'node:test'
import assert from 'node:assert/strict'
import {brief} from '../src/lab-brief.ts'
import {compile,samples,starter} from '../src/lab-compiler.ts'
import {limits} from '../src/lab.ts'

test('the text for an assistant shows only commands that compile',()=>{
  const text=brief(starter)
  // Wrap each single command from the description into the smallest program around it.
  const commands=[...text.matchAll(/^(rocket\.\w+\(.*?\)|rocket = .*?\}\)|self\.(?:dash|jump)\(.*?\)) —/gm)].map(m=>m[1])
  assert.ok(commands.length>=6&&commands.includes('self.jump(rocket)'),commands.join('\n'))
  for(const command of commands){
    const create=command.includes('create')?'':'rocket = projectile.create({speed: 200, energy: 50})\n  '
    const event=command.startsWith('rocket.charge(')?'hold':'press'
    assert.equal(compile(`let rocket\non.${event}("LMB", () => {\n  ${create}${command}\n})`).ops.length,create?2:1,command)
  }
  const hits=[...text.matchAll(/^(p\.\w+\(.*?\)) —/gm)].map(m=>m[1])
  assert.equal(hits.length,5)
  for(const command of hits){
    const code=`let a\non.press("LMB", () => a = projectile.create({speed: 200, energy: 50}))\non.hit(p => { ${command} })`
    assert.equal(compile(code).ops[1].event,'hit',command)
  }
  const examples=text.split('ПРИМЕРЫ\n')[1].split('\n\nМОЯ ПРОГРАММА')[0].split(/^\/\/ .*\n/m).filter(s=>s.trim())
  assert.equal(examples.length,3)
  for(const code of examples)assert.ok(compile(code).ops.length)
})

test('every method and limit of the engine is named, the program and its error come along',()=>{
  const text=brief('let mine // моя','Строка 1 · Добавьте projectile.create')
  const used=new Set(samples.flatMap(([,s])=>[...s.matchAll(/\.(\w+)\(/g)].map(m=>m[1])))
  for(const method of [...used,'press','hold','release','tick','hit','param'])assert.ok(text.includes(method+'('),method)
  for(const [key,range] of Object.entries(limits))assert.ok(text.includes(range.join(range[0]<0?'…':'–')),key)
  assert.match(text,/МОЯ ПРОГРАММА СЕЙЧАС\nlet mine \/\/ моя\n\nОШИБКА\nСтрока 1/)
  assert.match(brief('let a','','Попадите в мишень.'),/let a\n\nЗАДАЧА НА ПОЛЕ\nПопадите в мишень\.\n/)
  assert.doesNotMatch(brief(starter),/ОШИБКА|ЗАДАЧА|undefined|NaN/)
  assert.ok(text.length<8000,String(text.length))
})
