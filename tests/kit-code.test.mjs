import test from 'node:test'
import assert from 'node:assert/strict'
import {examples,idle,shotCost,validKit} from '../src/abilities.ts'
import {kitCode} from '../src/kit-code.ts'
import {compile} from '../src/lab-compiler.ts'
import {actionCost} from '../src/lab.ts'
import {createLab,step} from '../src/world.ts'

let seed=7
const rnd=()=>{seed=(seed*48271)%2147483647;return seed/2147483647}
const int=(a,b)=>a+Math.floor(rnd()*(b-a+1)),pick=a=>a[int(0,a.length-1)]
function randomKit(){
  for(;;){
    const count=int(1,9),layout=pick(['fan','row','ring','manual'])
    const k={name:'Проба «»\u2028 // x',spread:int(0,180),count,range:int(80,240),direction:pick(['move','back','aim','stay']),
      delays:pick([[0],[0,12],[0,12,24]]),power:int(12,60),cooldown:int(12,60),layout,angles:layout==='manual'?Array.from({length:count},()=>int(-180,180)):[],
      speed:int(10,26),radius:int(5,13),curve:pick([0,int(-120,120)]),bounce:rnd()<.4,split:rnd()<.4,blast:rnd()<.4,
      action:pick(['off','pulse','copy','orbit']),origin:pick(['start','end']),wait:pick([0,int(0,45)]),force:int(12,48)}
    if(validKit(k))return k
  }
}

test('any valid kit becomes a program that compiles, is affordable and works without an error',()=>{
  for(const k of [...examples,...Array.from({length:400},randomKit)]){
    const source=kitCode(k),program=compile(source)
    for(const key of ['LMB','Space'])assert.ok(actionCost(program,key)<=100,key+' '+actionCost(program,key)+'\n'+source)
    for(const act of [{fire:true},{dash:true}]){
      const w=createLab(program)
      w.heroes[0].p=w.heroes[0].prev={x:0,y:100}
      for(let t=0;t<90;t++){
        step(w,{0:{...idle,cursor:{x:300,y:100},...(t<2?act:{})}})
        assert.ok(!w.lab.error||/осталось|не хватает|осталось энергии|выстрела/i.test(w.lab.error),w.lab.error+'\n'+source)
      }
      if(act.fire)assert.ok(w.lab.used>=k.power,source)
    }
  }
})

test('the program keeps the number of barrels, the angles, the damage and the skill',()=>{
  const by=name=>examples.find(k=>k.name===name)
  const ops=name=>compile(kitCode(by(name))).ops
  const shooter=ops('Стрелок'),shots=shooter.filter(o=>o.op==='create')
  assert.deepEqual(shots.map(o=>[o.energy,o.angle??0]),[[10,-8],[10,0],[10,8]])
  assert.deepEqual(shooter.filter(o=>o.op==='dash').map(o=>[o.direction,o.range]),[['move',148]])
  const comet=ops('Комета')
  assert.ok(comet.some(o=>o.event==='hit'&&o.op==='burst'))
  assert.equal(comet.find(o=>o.op==='create').energy,42)
  assert.ok(comet.some(o=>o.op==='split'&&o.count===8&&o.spread===360))
  const splinters=ops('Осколки')
  assert.ok(splinters.some(o=>o.event==='tick'&&o.op==='split'&&o.after===167&&o.key==='LMB'))
  assert.ok(splinters.every(o=>o.op!=='create'||o.key!=='LMB'||o.bounces===2))
  // The pulse stays where the hero was.
  assert.ok(splinters.findIndex(o=>o.op==='create'&&o.key==='Space')<splinters.findIndex(o=>o.op==='dash'))
  assert.equal(ops('Водоворот').filter(o=>o.op==='create'&&o.key==='LMB').length,8)
  assert.ok(shotCost(by('Стрелок'))>=30)
})

test('what Lab cannot repeat is said in comments, a strange name stays inside its line',()=>{
  const code=kitCode({...examples[2],speed:26,curve:50,layout:'row'})
  for(const word of ['Скорость','Волны','поворота','веером'])assert.match(code,new RegExp('^// .*'+word,'m'),word)
  assert.doesNotMatch(kitCode({...examples[0],speed:15}),/\/\/ (Скорость|Волны)/)
  // Everything that acts in another way is named.
  const base={...examples[0],speed:12}
  for(const [change,word] of [[{blast:true,count:1},'у стены его нет'],[{split:true,bounce:true},'не отскакивают'],
    [{action:'pulse',origin:'end',wait:20},'не идёт за героем'],[{action:'copy',count:9,split:true,power:24,direction:'stay'},'Эхо собрано из осколков']])
    assert.ok(kitCode({...base,...change}).includes(word),word)
  // The echo keeps the side the barrels look to, delayed drones wait.
  const side=compile(kitCode({...base,layout:'manual',angles:Array(9).fill(90),count:9,power:24,action:'copy',range:80})).ops
  assert.ok(side.filter(o=>o.key==='Space'&&o.op==='create').every(o=>o.angle===90))
  const drones=compile(kitCode({...base,action:'orbit',wait:45,force:36})).ops
  assert.equal(drones.find(o=>o.op==='shoot').after,750)
  const odd=kitCode({...examples[0],name:'a\nlet x'})
  assert.ok(compile(odd))
})
