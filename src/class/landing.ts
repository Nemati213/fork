import '@fontsource-variable/nunito'
import './base.css'
import './landing.css'
import {challenges} from '../challenges.ts'
import type {Scene} from '../challenge.ts'
import {compile,LabError} from '../lab-compiler.ts'
import {codeEditor} from '../editor.ts'
import {el,h,plural,stars} from './dom.ts'
import {plans} from './plans.ts'
import {stage} from './stage.ts'

const starter=`let shell

on.press("LMB", () => {
  shell = projectile.create({speed: 300, energy: 60})
})

on.tick(p => {
  if (p.age >= 500) p.split(3, 40)
})`
const scene:Scene={name:'Три цели',hero:{x:-190,y:40},still:true,duration:3200,
  targets:{1:{x:170,y:-90},2:{x:215,y:40},3:{x:170,y:170}},
  keys:[{t:300,cursor:{x:215,y:40},fire:true},{t:400,fire:false}],
  goals:([1,2,3] as const).map(target=>({kind:'damage',target,min:15}))}

function lamps(ok:(boolean|undefined)[]){
  el('goals').replaceChildren(...ok.map(v=>h('i',{class:v===undefined?'':v?'yes':'no'})))
}
function say(text:string,tone=''){el('status').textContent=text;el('status').className=tone}
const pane=stage(el<HTMLCanvasElement>('field'),{
  tick:run=>lamps(scene.goals.map(g=>run.check(g).ok||undefined)),
  end:run=>{
    const r=run.result(),hits=r.goals.filter(g=>g.ok).length
    lamps(r.goals.map(g=>g.ok))
    if(r.ok)say('Готово, задача решена. Так выглядит весь курс.','good')
    else say(r.error||'Попаданий '+hits+' из 3. Веер слишком '+(hits===1?'узкий или широкий':'узкий')+'.','bad')
  }
})
const editor=codeEditor(el('editor'),starter,run,()=>say('Нажмите «Запустить» или Ctrl+Enter.'))
function run(){
  try{pane.start(compile(editor.state.doc.toString()),scene);say('')}
  catch(e){
    if(!(e instanceof LabError))throw e
    say('Строка '+e.line+' · '+e.message,'bad')
  }
}
el('run').onclick=()=>{pane.unlock();run()}
lamps([undefined,undefined,undefined])
if(matchMedia('(prefers-reduced-motion:reduce)').matches){pane.show(compile(starter),scene);say('Нажмите «Запустить».')}
else run()

el('mini3').append(...[['Марк','4 попытки'],['Соня','3 попытки']].map(([a,b])=>h('div',{},h('b',{},a),h('em',{},b))))
// Positive: solved with stars. Negative: failed tries. Zero: untouched.
const sample:[string,...number[]][]=[['Алиса',3,3,2,3,2,-1],['Марк',2,3,-4,0,0,0],['Тимур',3,2,3,3,-2,0],['Соня',1,3,2,-3,0,0],['Лев',3,3,3,3,3,2]]
el('sample').append(h('thead',{},h('tr',{},h('th',{},'Ученик'),...sample[0].slice(1).map((_,i)=>h('th',{},i+1)))),
  h('tbody',{},...sample.map(([name,...cells])=>h('tr',{},h('th',{},name),...cells.map(v=>
    h('td',{},h('span',{class:v>0?'done':v<=-3?'stop':v<0?'tried':''},v>0?stars(v):v<0?-v:'·')))))))
el('programTitle').textContent=plural(challenges.length,'задача','задачи','задач')+' от первого выстрела до обороны'
el('list').append(...challenges.map(c=>h('li',{},h('b',{},c.title),h('span',{},c.topic))))
el('plans').append(...Object.values(plans).map(p=>h('div',{},h('h3',{},p.name),h('p',{},p.for),
  h('strong',{},p.price+' ',h('small',{},p.term)),h('ul',{},...p.list.map(t=>h('li',{},t))),
  h('a',{class:'button'+(p===plans.school?' primary':''),href:'/teacher#new'},p===plans.trial?'Начать':'Начать с пробы'))))
