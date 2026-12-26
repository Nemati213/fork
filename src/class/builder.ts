import '@fontsource-variable/nunito'
import './base.css'
import './builder.css'
import {R,distance,valid,type Point} from '../map.ts'
import {Run,grade,goalText,type Challenge,type Goal,type Report} from '../challenge.ts'
import {bounds,Recorder} from '../custom.ts'
import {compile,LabError} from '../lab-compiler.ts'
import {codeEditor} from '../editor.ts'
import {labCursor,mouse} from '../view.ts'
import {api,ApiError,type Me} from './api.ts'
import {el,h,plural,stars} from './dom.ts'
import {stage} from './stage.ts'

type Own=Challenge & {solution:string}
const example=`let shell

on.press("LMB", () => {
  shell = projectile.create({speed: 300, energy: 40})
})

on.release("LMB", () => {
  shell.split(3, 40)
})`
const blank=():Own=>({id:'',title:'',topic:'',level:1,story:'',hint:'',starter:example.replace('3, 40','3, 200'),solution:example,par:{energy:40,ops:2},
  scenes:[{name:'Сцена 1',hero:{x:-190,y:40},targets:{1:{x:170,y:-40},3:{x:170,y:120}},still:true,duration:3000,keys:[],goals:[]}]})
const things={0:'Герой',1:'Красная мишень',2:'Фиолетовый бот',3:'Оранжевая мишень',4:'Круг для героя'} as const
type Thing=keyof typeof things
let task=blank(),shelf:Own[]=[],index=0,circle:Point|undefined,recorder:Recorder|undefined,dirty=false
const scene=()=>task.scenes[index]
const canvas=el<HTMLCanvasElement>('field')
const field=(id:string)=>el<HTMLInputElement>(id)

const pane=stage(canvas,{
  tick:run=>{if(recorder&&run.time>=bounds.duration[1])stop()},
  input:(run,input)=>recorder?.add(run.time,input),
  end:run=>{
    const r=run.result()
    say(r.error||(r.goals.length?(r.ok?'Запись повторяется, все отмеченные цели выполнены.':'В повторе не вышло: '+r.goals.filter(g=>!g.ok).map(g=>g.text.toLowerCase()).join(', ')+'.'):'Запись проиграна. Отметьте цели.'),r.ok&&r.goals.length?'good':'')
    setTimeout(()=>{if(!pane.playing)layout()},900)
  }
})
const solution=codeEditor(el('solution'),task.solution,()=>{if(!recorder)replay()},s=>{task.solution=s;touch()})
const starter=codeEditor(el('starter'),task.starter,()=>{},s=>{task.starter=s;touch()})
function touch(){dirty=true}
function say(text:string,tone=''){el('status').textContent=text;el('status').className=tone}

function build(source:string,name:string){
  try{return compile(source)}
  catch(e){
    if(!(e instanceof LabError))throw e
    say(name+', строка '+e.line+': '+e.message,'bad')
  }
}
// Layout mode shows the scene at rest and lets the teacher drag everything.
function layout(){
  const s=scene()
  circle=s.goals.find(g=>g.kind==='reach')?.p??circle
  pane.stop()
  pane.show({version:4,ops:[]},{...s,keys:s.keys.length?s.keys:[{t:0,cursor:{x:s.hero.x+200,y:s.hero.y}}],
    goals:[...s.goals.filter(g=>g.kind!=='reach'),...(circle?[{kind:'reach' as const,p:circle,radius:70}]:[])]})
  canvas.classList.add('edit')
  el('palette').replaceChildren(...([1,2,3,4] as const).map(id=>{
    const box=h('input',{type:'checkbox',onchange:()=>toggle(id)}) as HTMLInputElement
    box.checked=id===4?!!circle:!!s.targets[id]
    return h('label',{},box,things[id])
  }),...(s.targets[2]?[flag('still','Бот стоит на месте'),flag('armed','Бот стреляет')]:[]))
  el('scenes').replaceChildren(...task.scenes.map((x,i)=>h('button',{'aria-pressed':String(i===index),onclick:()=>{index=i;circle=undefined;layout();results()}},x.name)),
    ...(task.scenes.length<bounds.scenes?[h('button',{title:'Добавить сцену с другой расстановкой',onclick:addScene},'+')]:[]),
    ...(task.scenes.length>1?[h('button',{title:'Убрать эту сцену',class:'danger',onclick:()=>{task.scenes.splice(index,1);index=0;circle=undefined;touch();layout();results()}},'−')]:[]))
  const n=s.keys.length
  el('recorded').textContent=n?'Запись есть: '+(s.duration/1000).toFixed(1).replace('.',',')+' с, '+plural(n,'кадр','кадра','кадров')+'.':'Записи пока нет.'
}
function flag(name:'still'|'armed',text:string){
  const box=h('input',{type:'checkbox',onchange:()=>{scene()[name]=box.checked;changed()}}) as HTMLInputElement
  box.checked=!!scene()[name]
  return h('label',{},box,text)
}
// Moving anything makes the old recording meaningless.
function changed(){
  const s=scene()
  s.keys=[];s.goals=[]
  touch();layout();results()
}
function free(near:Point){
  for(let r=0;r<500;r+=40)for(let a=0;a<8;a++){
    const p={x:Math.round(near.x+r*Math.cos(a*Math.PI/4)),y:Math.round(near.y+r*Math.sin(a*Math.PI/4))}
    if(valid(p)&&everything().every(([,q])=>distance(p,q)>3*R))return p
  }
  return near
}
function everything():[Thing,Point][]{
  const s=scene()
  return [[0,s.hero],...([1,2,3] as const).flatMap(id=>s.targets[id]?[[id,s.targets[id]] as [Thing,Point]]:[]),...(circle?[[4,circle] as [Thing,Point]]:[])]
}
function toggle(id:1|2|3|4){
  const s=scene()
  if(id===4)circle=circle?undefined:free({x:s.hero.x+40,y:s.hero.y-140})
  else if(s.targets[id])delete s.targets[id]
  else s.targets[id]=free({x:s.hero.x+300,y:s.hero.y+(id-2)*120})
  changed()
}
function addScene(){
  const {hero,targets,still,armed}=scene()
  task.scenes.push({name:'Сцена '+(task.scenes.length+1),hero:{...hero},targets:structuredClone(targets),still,armed,duration:3000,keys:[],goals:[]})
  index=task.scenes.length-1
  touch();layout();results()
  say('Сдвиньте мишени и запишите игру ещё раз. Две разные сцены не дают подогнать ответ.')
}

let held:Thing|undefined,grip={x:0,y:0}
canvas.addEventListener('pointerdown',e=>{
  if(pane.playing||e.button)return
  track(e)
  const p=labCursor(),hit=everything().filter(([id,q])=>distance(p,q)<(id===4?70:R+14)).sort((a,b)=>distance(p,a[1])-distance(p,b[1]))[0]
  if(!hit)return
  held=hit[0];grip={x:hit[1].x-p.x,y:hit[1].y-p.y}
  canvas.setPointerCapture(e.pointerId)
  canvas.classList.add('drag')
})
canvas.addEventListener('pointermove',e=>{
  if(held===undefined)return
  track(e)
  const c=labCursor(),p={x:Math.round(c.x+grip.x),y:Math.round(c.y+grip.y)},s=scene()
  if(!valid(p)||held!==4&&everything().some(([id,q])=>id!==held&&id!==4&&distance(p,q)<2*R+4))return
  if(held===0)s.hero=p
  else if(held===4)circle=p
  else s.targets[held]=p
  pane.place(held===0?0:held===4?4:held,p)
})
canvas.addEventListener('lostpointercapture',()=>{
  if(held===undefined)return
  held=undefined
  canvas.classList.remove('drag')
  changed()
})
function track(e:PointerEvent){
  const box=canvas.getBoundingClientRect()
  mouse.x=e.clientX-box.left;mouse.y=e.clientY-box.top
}

function record(){
  if(recorder){stop();return}
  const program=build(task.solution,'Эталон')
  if(!program)return
  recorder=new Recorder()
  canvas.classList.remove('edit')
  el('labPlay').classList.add('live')
  freeze(true)
  el('record').textContent='Закончить'
  el('record').classList.add('on')
  el('notice').textContent='Идёт запись. Сыграйте сцену и нажмите «Закончить».'
  pane.unlock()
  pane.start(program,{...scene(),goals:circle?[{kind:'reach',p:circle,radius:70}]:[]},true)
}
// The recording belongs to the scene and layout it was started on.
function freeze(on:boolean){
  for(const n of document.querySelectorAll<HTMLButtonElement>('#palette input,#scenes button,#shelf,#replay,#remove,#go'))n.disabled=on
}
function stop(){
  const rec=recorder,run=pane.run
  if(!rec||!run)return
  recorder=undefined
  el('labPlay').classList.remove('live')
  freeze(false)
  el('record').textContent='Записать заново'
  el('record').classList.remove('on')
  el('notice').textContent=''
  const s=scene(),keys=rec.result()
  if(!keys.some(k=>k.fire||k.dash||k.x||k.y)){layout();say('В записи нет ни одного действия. Попробуйте ещё раз.','bad');return}
  if(keys.length>bounds.keys){layout();say('Слишком много движений. Сыграйте короче и спокойнее.','bad');return}
  s.keys=keys
  // Leave a moment after the last action for shots to land.
  s.duration=Math.min(bounds.duration[1],Math.max(bounds.duration[0],Math.ceil((Math.max(run.time,keys.at(-1)!.t)+600)/100)*100))
  s.goals=[]
  touch();layout();results(true)
}
function replay(){
  const program=build(task.solution,'Эталон')
  if(!program)return
  if(!scene().keys.length){say('Сначала запишите игру.','bad');return}
  canvas.classList.remove('edit')
  pane.unlock()
  pane.start(program,scene())
}
function outcome(){
  const s=scene(),program=build(task.solution,'Эталон')
  if(!program||!s.keys.length)return
  const run=new Run(program,s)
  while(!run.done)run.step()
  return run
}
// Offer goals from what the recorded solution really achieved.
function results(suggest=false){
  const run=outcome(),s=scene()
  if(!run){el('goals').replaceChildren(h('p',{},'Сначала запишите игру.'));return}
  const options:Goal[]=[]
  for(const id of [1,2,3] as const)if(s.targets[id]){
    if(run.downs[id])options.push({kind:'down',target:id})
    options.push(run.damage[id]?{kind:'damage',target:id,min:Math.max(1,Math.floor(run.damage[id]*.8))}:{kind:'spare',target:id})
  }
  if(run.world.lab!.blocked)options.push({kind:'blocked',min:Math.max(1,Math.floor(run.world.lab!.blocked*.8))})
  if(s.armed)options.push({kind:'hp',min:Math.max(1,Math.floor(run.low))})
  if(circle&&run.check({kind:'reach',p:circle,radius:70}).ok)options.push({kind:'reach',p:circle,radius:70})
  if(run.energy)options.push({kind:'energy',max:Math.ceil(run.energy*1.1)})
  if(suggest)s.goals=options.filter(g=>['damage','blocked','reach'].includes(g.kind)).slice(0,bounds.goals)
  const same=(a:Goal,b:Goal)=>a.kind===b.kind&&('target' in a?a.target:0)===('target' in b?b.target:0)
  el('goals').replaceChildren(...options.map(option=>{
    const chosen=s.goals.find(g=>same(g,option)),goal=chosen??option
    const key='min' in goal?'min':'max' in goal?'max':undefined
    const box=h('input',{type:'checkbox',onchange:()=>{
      s.goals=box.checked?[...s.goals,goal]:s.goals.filter(g=>g!==goal)
      touch();layout()
    }}) as HTMLInputElement
    box.checked=!!chosen
    const title=h('span',{},goalText(goal))
    const amount=key&&h('input',{type:'number',min:1,max:1000,value:(goal as Record<string,unknown>)[key],'aria-label':'Порог',onchange:(e:Event)=>{
      Object.assign(goal,{[key]:Math.max(1,Math.round(Number((e.target as HTMLInputElement).value)||1))})
      title.textContent=goalText(goal)
      touch();layout()
    }})
    return h('label',{},box,title,amount,h('small',{},'в записи '+Math.round(run.check(goal).value)))
  }))
}

function put(next:Own){
  task=structuredClone(next)
  index=0;circle=undefined;recorder=undefined
  for(const id of ['title','topic','story','hint'] as const)field(id).value=task[id]
  field('level').value=String(task.level)
  const fill=(view:typeof solution,text:string)=>view.dispatch({changes:{from:0,to:view.state.doc.length,insert:text}})
  fill(solution,next.solution);fill(starter,next.starter)
  el('remove').hidden=!task.id
  el('record').textContent=scene().keys.length?'Записать заново':'Записать игру'
  dirty=false
  layout();results();say('')
}
function menu(){
  el('shelf').replaceChildren(h('option',{value:''},'Новая задача'),...shelf.map(t=>h('option',{value:t.id},t.title)))
  field('shelf').value=task.id
}
el('shelf').onchange=()=>{
  if(dirty&&!window.confirm('Несохранённые правки пропадут. Открыть другую задачу?')){menu();return}
  put(shelf.find(t=>t.id===field('shelf').value)??blank())
}
for(const id of ['title','topic','story','hint'] as const)field(id).oninput=()=>{task[id]=field(id).value;touch()}
el('level').onchange=()=>{task.level=Number(field('level').value) as 1|2|3;touch()}
el('record').onclick=record
el('replay').onclick=replay
el('remove').onclick=async()=>{
  if(!window.confirm('Удалить задачу «'+task.title+'»? Она исчезнет из всех групп. Вернуть её нельзя.'))return
  try{await api('DELETE','tasks/'+task.id);await load();put(blank());menu()}
  catch(e){say((e as Error).message,'bad')}
}
el('go').onclick=async()=>{
  const bare=task.scenes.findIndex(s=>!s.keys.length||!s.goals.length)
  if(bare>=0){index=bare;layout();results();say('«'+scene().name+'»: '+(scene().keys.length?'отметьте хотя бы одну цель.':'запишите игру.'),'bad');return}
  const program=build(task.solution,'Эталон')
  if(!program||!build(task.starter,'Заготовка'))return
  const {id,solution,...body}=task
  const own=grade(solution,task)
  body.par={energy:Math.ceil(own.energy),ops:program.ops.length}
  el<HTMLButtonElement>('go').disabled=true
  say('Сервер проверяет эталон и заготовку…')
  try{
    const saved=await api<{task:Own,report:Report}>(id?'PATCH':'POST',id?'tasks/'+id:'tasks',{task:body,solution})
    await load();put(saved.task);menu()
    el('status').replaceChildren('Сохранено. Теперь выдайте задачу группе в кабинете. ',stars(saved.report.stars))
    el('status').className='good'
  }catch(e){
    if(!(e instanceof ApiError))throw e
    say(e.message,'bad')
  }finally{el<HTMLButtonElement>('go').disabled=false}
}
window.addEventListener('beforeunload',e=>{if(dirty)e.preventDefault()})
async function load(){shelf=(await api<{tasks:Own[]}>('GET','tasks')).tasks}
try{
  await api<Me>('GET','me')
  await load()
  menu()
  put(shelf.find(t=>'#'+t.id===location.hash)??blank())
  menu()
}catch{location.href='/teacher'}
