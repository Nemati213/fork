import '@fontsource-variable/nunito'
import './base.css'
import './play.css'
import {challenges} from '../challenges.ts'
import {goalText,type Challenge,type GoalResult,type Run} from '../challenge.ts'
import {compile,LabError} from '../lab-compiler.ts'
import {codeEditor} from '../editor.ts'
import {api,ApiError,type Cell,type Join,type Play,type Rank,type Submitted} from './api.ts'
import {el,h,plural,stars,store} from './dom.ts'
import {reference} from './reference.ts'
import {stage} from './stage.ts'

let me:Play,task:Challenge,scene=0,busy=false,graded=false,noticeUntil=0
let verdicts:(boolean|undefined)[]=[]
const pane=stage(el<HTMLCanvasElement>('field'),{tick,end})
const editor=codeEditor(el('editor'),'',()=>run(),source=>{
  if(!task||source===savedSource())return
  store.set(draftKey(),source)
  verdicts=[]
  scenes()
  say('Код изменён. Запусти сцену или сдай решение.')
})
const source=()=>editor.state.doc.toString()
const draftKey=()=>'fork-class:'+me.student.id+':'+task.id
const savedSource=()=>store.get(draftKey())??me.sources[task.id]??task.starter
const list=()=>me.tasks.flatMap(t=>[...challenges,...me.custom].find(c=>c.id===t.id)??[])

function say(text:string,tone='',...extra:Node[]){
  el('status').className=tone
  el('status').replaceChildren(text,...extra)
}
function dialog(title:string,...body:(Node|string)[]){
  const box=el<HTMLDialogElement>('dialog')
  box.querySelector('h2')!.textContent=title
  box.querySelector('div')!.replaceChildren(...body)
  if(!box.open)box.showModal()
}
el('dialog').querySelector<HTMLElement>('.shut')!.onclick=()=>el<HTMLDialogElement>('dialog').close()

function goals(results?:GoalResult[]){
  const {goals}=task.scenes[scene]
  el('goals').replaceChildren(...goals.map((g,i)=>{
    const r=results?.[i]
    const known=!!r&&(!pane.playing||r.ok&&!['hp','energy','spare','reach'].includes(g.kind))
    return h('div',{class:known?(r.ok?'yes':'no'):''},h('i'),h('span',{},goalText(g)),
      r&&!['down','reach'].includes(g.kind)&&h('small',{},Math.round(r.value)))
  }))
}
function scenes(){
  el('scenes').replaceChildren(...task.scenes.map((s,i)=>h('button',{
    class:verdicts[i]===undefined?'':verdicts[i]?'yes':'no','aria-pressed':String(i===scene),
    onclick:()=>{scene=i;run()}},s.name)))
}
function nav(){
  el('tasks').replaceChildren(...list().map((c,i)=>{
    const cell=me.cells[c.id]
    const state=cell?.ok?'решена':cell?'есть попытки':'не начата'
    return h('button',{class:cell?.ok?'done':cell?'tried':'',title:c.title+' · '+state,'aria-label':'Задача '+(i+1)+', '+c.title+', '+state,
      'aria-current':String(c===task),onclick:()=>open(c)},i+1)
  }))
  el('tasks').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function tick(run:Run){
  goals(task.scenes[scene].goals.map(g=>run.check(g)))
  const {lab}=run.world
  if(lab!.error){el('notice').textContent=lab!.error;noticeUntil=performance.now()+2200}
  else if(performance.now()>noticeUntil)el('notice').textContent=''
}
function end(run:Run){
  const result=run.result()
  verdicts[scene]=result.ok
  goals(result.goals)
  scenes()
  el('notice').textContent=''
  // After grading keep the server verdict on screen.
  if(graded)return
  if(result.ok){
    const rest=task.scenes.length-1
    say(rest?'Сцена пройдена. Сервер проверит все '+plural(rest+1,'сцену','сцены','сцен')+'.':'Сцена пройдена. Можно сдавать.','good')
  }else say(result.error||'Не хватило: '+result.goals.filter(g=>!g.ok).map(g=>g.text.toLowerCase()).join(', ')+'.','bad')
}
function build(){
  try{return compile(source())}
  catch(e){
    if(!(e instanceof LabError))throw e
    const line=editor.state.doc.line(Math.min(e.line,editor.state.doc.lines))
    editor.dispatch({selection:{anchor:line.from,head:line.to},scrollIntoView:true})
    editor.focus()
    say('Строка '+e.line+' · '+e.message,'bad')
  }
}
function run(byHand=false){
  graded=false
  play(byHand)
  if(pane.playing)say(byHand?'Управляй сам. Мышь целится, ЛКМ и Space запускают программу, WASD двигает героя.':'Сцена «'+task.scenes[scene].name+'». Игрок действует по сценарию, твой код решает, что будет дальше.')
}
function play(byHand=false){
  help(false)
  pane.stop()
  const program=build()
  el('hand').setAttribute('aria-pressed',String(byHand&&!!program))
  if(!program)return
  noticeUntil=0
  el('notice').textContent=''
  scenes()
  pane.start(program,task.scenes[scene],byHand)
  goals()
}
function open(next:Challenge){
  task=next
  scene=0
  graded=false
  verdicts=[]
  if(location.hash!=='#'+task.id)history.replaceState(null,'','#'+task.id)
  document.title=task.title+' · FORK Класс'
  el('topic').textContent=task.topic
  el('title').textContent=task.title
  el('text').textContent=task.story
  const hint=el<HTMLDetailsElement>('hint')
  hint.open=false
  hint.querySelector('p')!.textContent=task.hint
  help(false)
  editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:savedSource()},selection:{anchor:0}})
  pane.stop()
  el('hand').setAttribute('aria-pressed','false')
  pane.show({version:4,ops:[]},task.scenes[0])
  const cell=me.cells[task.id]
  if(cell?.ok)say('Задача решена. ','good',stars(cell.stars))
  else say('Запусти заготовку и посмотри, чего не хватает.')
  after(!!cell?.ok)
  goals();scenes();nav()
}
function after(solved:boolean){
  const all=list(),next=all[all.indexOf(task)+1]
  el('next').hidden=!solved||!next
  el('next').onclick=()=>next&&open(next)
  el('submit').classList.toggle('primary',!solved||!next)
}
async function submit(){
  if(busy||!build())return
  busy=true
  const current=task,sent=source()
  el<HTMLButtonElement>('submit').disabled=true
  say('Проверяем на сервере…')
  try{
    const {report,cell}=await api<Submitted>('POST','submit',{task:current.id,source:sent})
    const before=me.cells[current.id]?.stars??0
    me.cells[current.id]=cell
    me.sources[current.id]=sent
    if(task!==current){nav();return}
    verdicts=report.scenes.map(s=>s.ok)
    const failed=report.scenes.findIndex(s=>!s.ok)
    graded=true
    if(failed>=0)scene=failed
    play()
    if(report.ok){
      const more=report.stars<3?tips(current,report.energy,report.ops):'Лучше не бывает.'
      say((report.stars>before&&before?'Новый рекорд! ':'Решено! '),'good',stars(report.stars),document.createTextNode(more))
    }else{
      const why=report.scenes[failed]
      say('Пройдено '+report.passed+' из '+report.total+'. '+(why?'Сцена «'+why.name+'»: '+(why.error||why.goals.filter(g=>!g.ok).map(g=>g.text.toLowerCase()).join(', ')):report.error),'bad')
    }
    after(cell.ok)
    scenes();nav()
  }catch(e){
    if(!(e instanceof ApiError))throw e
    if(e.code==='unauthorized'){await enter();return}
    say(e.message,'bad')
  }finally{
    busy=false
    el<HTMLButtonElement>('submit').disabled=false
  }
}
function tips(c:Challenge,energy:number,ops:number){
  const wants=[]
  if(energy>c.par.energy)wants.push('уложись в '+c.par.energy+' энергии, сейчас '+energy)
  if(ops>c.par.ops)wants.push('в '+plural(c.par.ops,'команду','команды','команд')+', сейчас '+ops)
  return 'Для полного счёта '+wants.join(' и ')+'.'
}
function help(show:boolean){
  el('docs').setAttribute('aria-expanded',String(show))
  el('reference').hidden=!show
}
el('reference').append(...reference.flatMap(([code,text])=>[h('dt',{},code),h('dd',{},text)]))
el('docs').onclick=()=>help(!!el('reference').hidden)
el('run').onclick=()=>{pane.unlock();run()}
el('submit').onclick=()=>{pane.unlock();void submit()}
el('hand').onclick=()=>{
  pane.unlock()
  if(pane.manual){pane.stop();open(task)}else run(true)
}
el('slow').onclick=()=>{
  const on=pane.slow()
  el('slow').setAttribute('aria-pressed',String(on))
  el('slow').textContent=on?'0,25×':'1×'
}
el('reset').onclick=()=>{
  if(source()===task.starter)return
  // The edit goes through editor history, so Ctrl+Z brings the code back.
  editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:task.starter}})
  say('Вернули заготовку. Ctrl+Z в редакторе отменит.')
}
el('board').onclick=async()=>{
  try{
    const {rows}=await api<{rows:Rank[]}>('GET','board')
    dialog('Рейтинг группы',h('table',{},h('thead',{},h('tr',{},h('th',{},'№'),h('th',{},'Имя'),h('th',{},'Звёзды'),h('th',{},'Решено'))),
      h('tbody',{},...rows.map((r,i)=>h('tr',{class:r.me?'me':''},h('td',{},i+1),h('td',{},r.nick),h('td',{},r.stars),h('td',{},r.solved))))))
  }catch(e){say((e as Error).message,'bad')}
}
el('who').onclick=()=>dialog(me.student.nick,
  h('p',{},'Группа «'+me.group.name+'». Личный ключ нужен, чтобы войти под этим именем с другого устройства.'),
  h('p',{class:'bigkey'},me.student.key),
  h('button',{class:'danger',onclick:async()=>{
    await api('POST','leave').catch(()=>{})
    location.href='/play'
  }},'Выйти'))
window.addEventListener('hashchange',()=>{
  const next=me&&list().find(c=>'#'+c.id===location.hash)
  if(next&&next!==task)open(next)
})

el('joinForm').onsubmit=async e=>{
  e.preventDefault()
  const value=(id:string)=>el<HTMLInputElement>(id).value.trim()
  el('joinError').textContent=''
  try{
    await api<Join>('POST','join',{code:value('code').toUpperCase(),nick:value('nick'),key:value('key').toUpperCase()||undefined})
    await enter()
  }catch(err){
    if(err instanceof ApiError&&err.code==='nick_taken'){
      const again=!el('keyRow').hidden
      el('keyRow').hidden=false
      el('key').focus()
      el('joinError').textContent=again?'Ключ не подошёл.':''
    }else el('joinError').textContent=(err as Error).message
  }
}
async function enter(){
  try{me=await api<Play>('GET','play')}
  catch(e){
    if(e instanceof ApiError&&e.code!=='unauthorized')el('joinError').textContent=e.message
    el('play').hidden=true
    el('join').hidden=false
    const code=new URLSearchParams(location.search).get('code')
    if(code){el<HTMLInputElement>('code').value=code.slice(0,8).toUpperCase();el('nick').focus()}
    else el('code').focus()
    return
  }
  if(location.search)history.replaceState(null,'','/play'+location.hash)
  el('join').hidden=true
  el('play').hidden=false
  el('who').textContent=me.student.nick
  const all=list(),unsolved=(c:Challenge)=>!(me.cells[c.id] as Cell|undefined)?.ok
  if(!all.length){dialog('Пока нет задач','Учитель ещё не выдал задачи. Обнови страницу позже.');return}
  open(all.find(c=>'#'+c.id===location.hash)??all.find(unsolved)??all[0])
}
void enter()
