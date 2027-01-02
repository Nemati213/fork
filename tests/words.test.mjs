import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,samples} from '../src/lab-compiler.ts'
import {retell,scale} from '../src/lab-words.ts'
import {add,offered,remove,revise} from '../src/lab-blocks.ts'
import {kitCode} from '../src/kit-code.ts'
import {examples,HZ} from '../src/abilities.ts'
import {createLab,step} from '../src/world.ts'
import {rungs} from '../src/ladder.ts'

const sample=name=>samples.find(([n])=>n===name)[1]
const all=program=>retell(program).flatMap(c=>c.parts.flatMap(p=>p.lines))
// The whole retelling as plain text, a list stands after its condition.
const text=source=>retell(compile(source)).map(({title,parts})=>[title,...parts.flatMap(({lead,lines})=>
  [...lead?[lead+':']:[],...lines.map(l=>(lead?'- ':'')+l.text+(l.note?' ('+l.note+')':''))])].join('\n')).join('\n\n')
// Nothing is left out, nothing is told twice and no value is missing.
function whole(program,note){
  const lines=all(program)
  assert.deepEqual(lines.flatMap(l=>l.ops).sort((a,b)=>a-b),program.ops.map((_,i)=>i),note)
  for(const {title,parts} of retell(program)){
    assert.match(title,/^[А-Я]/,note)
    for(const {lead,lines} of parts){
      assert.ok(lead===undefined?lines.length:lines.length>1,note)
      for(const l of lines){
        assert.match(l.text,lead===undefined?/^[А-Я0-9]/:/^[а-я0-9]/,note)
        assert.doesNotMatch(l.text+l.note,/NaN|null|Infinity|\[object|  |undefined./,note)
      }
    }
  }
}

test('a mine is told from the press to the explosion',()=>{
  assert.equal(text(sample('Мина')),`Нажмите ЛКМ
Вылетит снаряд (45 энергии, 45 урона, скорость 300)

Пока снаряд на поле
Через 0,85 с снаряд:
- остановится
- взорвётся, как только враг окажется ближе 105 (на месте, через 0,15 с, урон разделят враги в радиусе 92)`)
})

test('press, hold and release of a button follow each other, its hits come next',()=>{
  const titles=source=>retell(compile(source)).map(c=>c.title)
  assert.deepEqual(titles(sample('Ракета и отскок')),['Нажмите ЛКМ','Держите ЛКМ','Отпустите ЛКМ','Нажмите Space'])
  assert.deepEqual(titles(sample('Телепорт')),['Нажмите Space','Отпустите Space','Нажмите ЛКМ'])
  assert.deepEqual(titles(sample('Заморозка')),['Нажмите ЛКМ','Снаряд ЛКМ попал во врага','Нажмите Space'])
  assert.deepEqual(titles(sample('Клещи')),['Нажмите ЛКМ','Пока снаряды на поле'])
  assert.deepEqual(titles(sample('Заморозка')+'\non.tick(p => p.turnToward(self, 90))').at(-1),'Пока снаряды любой кнопки на поле')
})

test('the second press reads as a choice',()=>{
  assert.equal(text(sample('Выстрел из засады')),`Нажмите ЛКМ
Если снаряд на поле, он полетит к курсору (скорость 800, урон меньше на 8)
Если снаряда нет на поле, на месте героя появится неподвижный снаряд (42 энергии, 41 урона)`)
  assert.match(text(sample('Автомат')),/Держите ЛКМ\nКогда снаряда нет на поле, вылетит/)
})

test('a round is named only if the name tells two rounds apart',()=>{
  assert.match(text(sample('Косой дубль')),/Вылетит снаряд \(22[^]*Вылетит снаряд «wing» на 75° левее прицела[^]*на месте снаряда «wing»[^]*С нового места вылетит быстрый снаряд \(/)
  for(const name of ['Телепорт','Мина по кнопке','Заряженный выстрел','Клещи'])assert.doesNotMatch(text(sample(name)),/«/,name)
})

test('a volley is one line',()=>{
  const volley=angles=>'let '+angles.map((_,i)=>'s'+i)+'\non.press("LMB", () => {\n'+
    angles.map((a,i)=>`s${i} = projectile.create({ speed: 500, energy: ${10+i}, angle: ${a} })`).join('\n')+'\n})'
  assert.match(text(volley([-20,0,20])),/\nВылетят 3 снаряда веером \(угол 40°, на всех 33 энергии и 33 урона, скорость 500\)$/)
  assert.match(text(volley([0,72,144,-144,-72])),/\nВылетят 5 снарядов во все стороны \(на всех 60/)
  assert.match(text(volley([30,40,50])),/веером на 40° правее прицела/)
  assert.match(text(volley([0,0,0])),/Вылетят 3 снаряда разом \(на всех/)
  assert.equal(all(compile(volley([-20,20]))).length,2)
  // One of them is needed later, so it keeps its own line and name.
  assert.match(text(volley([-20,0,20])+'\non.release("LMB", () => { s1.stop() })'),/Вылетит снаряд «s1» \(11/)
})

test('numbers say what the engine does, not what the code asks for',()=>{
  const boss=text(rungs.at(-1).source)
  assert.match(boss,/до 66° в секунду вместо 720, мешает скорость/)
  assert.match(boss,/радиус 11 вместо 40, мешает скорость/)
  assert.match(boss,/сила 55 вместо 200, мешает скорость/)
  // A drone stands still, so nothing holds it back.
  assert.match(text(sample('Дрон-стрелок')),/до 300° в секунду/)
  const w=createLab(compile(sample('Рикошет'))),aim={x:0,y:0,aim:0,fire:true,dash:false}
  step(w,{0:aim})
  assert.match(text(sample('Рикошет')),new RegExp(`\\(${w.lab.spent} энергии, ${w.shots[0].power} урона`))
  const mine=createLab(compile(sample('Мина по кнопке')))
  step(mine,{0:{...aim,fire:false,dash:true}})
  assert.match(text(sample('Мина по кнопке')),new RegExp(`неподвижный снаряд \\(${mine.lab.spent} энергии, ${mine.shots[0].power} урона`))
  const turn=createLab(compile(`let a\non.press("LMB", () => { a = projectile.create({speed: 200, energy: 50})\na.turnToward(input.cursor, 180) })`))
  step(turn,{0:{...aim,cursor:{x:-145,y:400}}})
  assert.equal(Math.round(turn.shots[0].aim*180/Math.PI*100)/100,3)
  assert.match(text(`let a\non.press("LMB", () => { a = projectile.create({speed: 200, energy: 50})\na.turnToward(input.cursor, 180) })`),/чуть довернёт к курсору \(не больше чем на 3°\)/)
})

test('a command that cannot work is called so',()=>{
  const shot='projectile.create({speed: 300, energy: 20})'
  assert.match(text(`let a\non.press("LMB", () => { a = ${shot}\na.burst()\na.stop() })`),/Команда «Остановить» не сработает: снаряда уже нет/)
  assert.match(text(`let a\non.press("LMB", () => { a = ${shot} })\non.release("LMB", () => { a.split(3, 40)\nself.jump(a) })`),/Прыжок отменит всё событие/)
  assert.match(text(`let a\non.press("LMB", () => { a = ${shot} })\non.tick("Space", p => p.stop())`),/Пока снаряд Space на поле\nНе сработает: Space не запускает снарядов/)
  // Time decides, not the order of the lines.
  assert.match(text(`let a\non.press("LMB", () => { a = ${shot} })\non.tick(p => { if (p.age >= 900) p.stop()\nif (p.age >= 500) p.burst() })`),/Через 0,9 с команда «Остановить» не сработает/)
  assert.match(text(`let a\non.press("LMB", () => { a = ${shot} })\non.tick(p => { if (p.age >= 900) p.burst()\nif (p.age >= 500) p.stop() })`),/Через 0,5 с снаряд остановится/)
  // The old round explodes, the new one takes its name.
  assert.match(text(`let a\non.press("LMB", () => { a.burst()\na = ${shot}\na.stop() })`),/Прежний снаряд взорвётся[^]*появится неподвижный снаряд/)
})

test('every bundled program is told completely',()=>{
  for(const [name,source] of [...samples,...examples.map(k=>[k.name,kitCode(k)]),['Хранитель',rungs.at(-1).source]])whole(compile(source),name)
  assert.doesNotMatch(scale,/NaN|undefined/)
})

test('random programs are told completely and the promised failures do fail',()=>{
  let seed=23,dead=0,worked=0
  const random=n=>((seed=Math.imul(seed,1103515245)+12345&0x7fffffff)>>>12)%n
  for(let n=0;n<240;n++){
    let source=samples[n%samples.length][1]
    for(let i=0;i<8;i++){
      const {ops}=compile(source),event=['press','hold','release','tick','hit'][random(5)],kinds=offered(event)
      const key=event==='tick'||event==='hit'?[undefined,'LMB','Space','E'][random(4)]:['LMB','Space','E'][random(3)]
      const one=random(ops.length),two=ops.findIndex((o,j)=>j>one&&o.event===ops[one].event&&o.key===ops[one].key)
      const edit=random(5)?add(source,ops,kinds[random(kinds.length)],event,key):two>0&&random(2)?{swap:[one,two]}:remove(ops,one)
      const result=typeof edit==='string'?edit:revise(source,edit)
      if(typeof result!=='string')source=result.source
    }
    const program=compile(source)
    whole(program,source)
    const lost=new Set(all(program).filter(l=>/не сработает|отменит всё событие/i.test(l.text)).flatMap(l=>l.ops))
    dead+=lost.size
    const w=createLab(program)
    for(let t=0;t<3*HZ;t++){
      const fire=t%50<30,dash=t%70>45,extra=t%60>20&&t%60<45
      step(w,{0:{x:0,y:0,aim:t/40,fire,dash,extra,cursor:{x:100,y:40}}})
      for(const i of w.lab.ran){
        worked++
        assert.ok(!lost.has(i),source+'\n'+i)
      }
    }
  }
  assert.ok(dead>40&&worked>5000,dead+' '+worked)
})
