import test from 'node:test'
import assert from 'node:assert/strict'
import {compile,LabError,paramsOf,samples,starter} from '../src/lab-compiler.ts'
import {actionCost,readProgram,VERSION} from '../src/lab.ts'
import {keep,loadShelf,PROGRAM_LIMIT,PROGRAMS_KEY,readShelf,storeShelf} from '../src/programs.ts'

const withParam=(source,p,value)=>source.slice(0,p.from)+value+source.slice(p.to)
const tuned=`let shot
const angle = param(60, 20, 120)
const power = param(35, 14, 60)

on.press("LMB", () => {
  shot = projectile.create({speed: 300, energy: power})
  shot.split(7, angle)
})`

test('params become numbers in the program and point back at their text',()=>{
  const params=paramsOf(tuned)
  assert.deepEqual(params.map(({name,value,min,max,line})=>[name,value,min,max,line]),[['angle',60,20,120,2],['power',35,14,60,3]])
  assert.equal(compile(tuned).ops[1].spread,60)
  const wide=withParam(tuned,params[0],115)
  assert.equal(wide,tuned.replace('60, 20','115, 20'))
  assert.equal(compile(wide).ops[1].spread,115)
  // The program itself stays plain data without any trace of the sliders.
  assert.deepEqual(Object.keys(compile(tuned)),['version','ops'])
})

test('every value of a slider must be playable, errors name the param line',()=>{
  const bad=(code,line,text)=>assert.throws(()=>compile(code),e=>e instanceof LabError&&e.line===line&&text.test(e.message),code)
  bad(tuned.replace('20, 120','20, 400'),2,/angle = 400.*строка 7/)
  bad(tuned.replace('14, 60','0, 60'),3,/power = 0/)
  bad(tuned.replace('60, 20','10, 20'),2,/между/)
  bad(tuned.replace('60, 20, 120','60, 120'),2,/param\(/)
  bad(tuned.replace('60, 20','6.5, 2'),2,/целых/)
  bad(tuned.replace('param(60, 20, 120)','fetch(60, 20, 120)'),2,/param\(/)
  bad(tuned.replace('split(7, angle)','split(7, param(60, 20, 120))'),7,/число/)
  bad(Array.from({length:7},(_,i)=>`const a${i} = param(1, 0, 2)`).join('\n')+'\n'+starter,7,/Максимум/)
  const {min,max,name}=paramsOf(tuned)[0]
  for(let v=min;v<=max;v++)assert.equal(compile(withParam(tuned,paramsOf(tuned)[0],v)).ops[1].spread,v,name)
  assert.equal(samples.filter(([,s])=>paramsOf(s).length).length,8)
})

test('the shelf survives damage, keeps names unique and never drops other programs',()=>{
  for(const raw of [null,'','{','[]','{"saved":5}',JSON.stringify({saved:[{name:'x'}]}),JSON.stringify({saved:[{name:'a',source:'x'.repeat(8193)}]})])
    assert.deepEqual(readShelf(raw),{saved:[],working:'',draft:''})
  // A clash with a new example or a broken neighbour costs nothing else.
  const mixed=readShelf(JSON.stringify({working:'w',saved:[{name:samples[0][0],source:'1'},{name:5},{name:'a',source:'2'},{name:'A',source:'3'}]}))
  assert.deepEqual(mixed,{working:'w',draft:'',saved:[{name:samples[0][0].slice(0,20).trim()+' 2',source:'1'},{name:'a',source:'2'},{name:'A 2',source:'3'}]})
  assert.deepEqual(readShelf(JSON.stringify(mixed)),mixed)
  const shelf=readShelf(null)
  assert.equal(keep(shelf,' Вьюга ',tuned),'')
  assert.equal(keep(shelf,'вьюга',starter),'')
  assert.deepEqual(shelf.saved,[{name:'вьюга',source:starter}])
  assert.match(keep(shelf,'мина',starter),/готовый пример/)
  assert.match(keep(shelf,'  ',starter),/Название/)
  for(let i=1;i<PROGRAM_LIMIT;i++)assert.equal(keep(shelf,'П'+i,starter),'')
  assert.match(keep(shelf,'Лишняя',starter),/до 12/)
  assert.equal(keep(shelf,'П3',tuned),'')
  assert.deepEqual(readShelf(JSON.stringify(shelf)),shelf)
})

test('a text that is too long never costs the saved programs',()=>{
  const data=new Map(),before=globalThis.localStorage
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}})
  try{
    const shelf={saved:[{name:'А',source:starter},{name:'Б',source:tuned}],working:starter,draft:'x'.repeat(250001)}
    assert.equal(storeShelf(shelf),'')
    assert.deepEqual(loadShelf(),{...shelf,draft:''})
    assert.match(keep(shelf,'А','x'.repeat(8193)),/8192/)
    assert.equal(shelf.saved[0].source,starter)
    // Control characters take six times more room in JSON.
    const kept=data.get(PROGRAMS_KEY)
    assert.match(storeShelf({...shelf,saved:Array.from({length:12},(_,i)=>({name:'П'+i,source:'\x01'.repeat(8192)}))}),/слишком большой/)
    assert.equal(data.get(PROGRAMS_KEY),kept)
  }finally{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:before})}
})

test('button cost covers the dearest event of each key',()=>{
  const cost=name=>['LMB','Space'].map(k=>actionCost(compile(samples.find(([n])=>n===name)[1]),k))
  assert.deepEqual(cost('Управляемая ракета'),[40,0])
  assert.deepEqual(cost('Рывок и мина'),[22,67])
  assert.deepEqual(cost('Веер из рывка'),[0,69])
})

test('a program from outside is copied field by field and refused with a reason',()=>{
  for(const [name,code] of samples)assert.deepEqual(readProgram(JSON.parse(JSON.stringify(compile(code)))),compile(code),name)
  const base=()=>JSON.parse(JSON.stringify(compile(starter)))
  const edit=change=>{const p=base();change(p);return readProgram(p)}
  assert.equal('evil' in edit(p=>{p.ops[0].evil=1;p.extra=1}).ops[0],false)
  for(const value of [null,5,[],{},{version:VERSION-1,ops:base().ops},{version:VERSION,ops:[]},{version:VERSION,ops:[null]},{version:VERSION,ops:[{op:'constructor',line:1}]},
    {version:VERSION,ops:Array(17).fill(base().ops[0])}])assert.equal(typeof readProgram(value),'string')
  assert.match(edit(p=>{p.ops[0].speed=9999}),/Строка 4.*speed/)
  assert.match(edit(p=>{p.ops[0].energy='40'}),/energy/)
  assert.match(edit(p=>{p.ops[1].handle='other'}),/Нет создания снаряда other/)
  assert.match(edit(p=>{p.ops[1].incoming='yes'}),/поиск цели/)
  assert.match(edit(p=>{p.ops[0].event='tick'}),/только по вводу/)
})
