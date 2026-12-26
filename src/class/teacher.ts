import '@fontsource-variable/nunito'
import './base.css'
import './teacher.css'
import {challenges} from '../challenges.ts'
import type {Challenge,Run} from '../challenge.ts'
import {compile,LabError} from '../lab-compiler.ts'
import {codeEditor} from '../editor.ts'
import {api,ApiError,type Cell,type GroupInfo,type GroupView,type Me,type StudentRow,type Task,type Try} from './api.ts'
import {ago,el,h,plural,stars,store} from './dom.ts'
import {lessons,missing,plan} from './lessons.ts'
import {plans} from './plans.ts'
import {stage} from './stage.ts'

const STUCK=3
let library:Challenge[]=challenges
let me:Me,groups:GroupInfo[]=[],view:GroupView|undefined,drawn=''
const play=()=>location.origin+'/play'

function toast(text:string){
  document.querySelector('.toast')?.remove()
  const node=h('div',{class:'toast',role:'status'},text)
  // A modal dialog hides everything outside itself, so the toast goes inside.
  ;(document.querySelector('dialog[open]')??document.body).append(node)
  setTimeout(()=>node.remove(),3200)
}
async function attempt<T>(work:Promise<T>){
  try{return await work}
  catch(e){
    if(!(e instanceof ApiError))throw e
    if(e.code==='unauthorized'){location.reload();return}
    toast(e.message)
  }
}
const box=el<HTMLDialogElement>('dialog')
function dialog(title:string,body:Node[],kind=''){
  box.className=kind==='show'?'wide':''
  box.querySelector('h2')!.textContent=title
  const place=box.querySelector('.body')!
  place.className='body '+kind
  place.replaceChildren(...body)
  if(!box.open)box.showModal()
}
for(const d of document.querySelectorAll('dialog'))d.querySelector<HTMLElement>('.shut')!.onclick=()=>d.close()
async function copy(text:string){
  try{await navigator.clipboard.writeText(text);toast('Скопировано')}
  catch{toast(text)}
}

// Sign in and sign up share one form.
let fresh=location.hash==='#new'
function authMode(){
  for(const row of document.querySelectorAll<HTMLElement>('[data-new]')){
    row.hidden=!fresh
    row.querySelector('input')!.required=fresh
  }
  el('password').setAttribute('autocomplete',fresh?'new-password':'current-password')
  el('authTitle').textContent=fresh?'Новый кабинет':'Вход для учителя'
  el('authGo').textContent=fresh?'Создать кабинет':'Войти'
  el('authSwitch').textContent=fresh?'У меня уже есть кабинет':'Создать кабинет'
  el('authError').textContent=''
}
el('authSwitch').onclick=()=>{fresh=!fresh;authMode()}
el('authForm').onsubmit=async e=>{
  e.preventDefault()
  const value=(id:string)=>el<HTMLInputElement>(id).value
  el<HTMLButtonElement>('authGo').disabled=true
  try{
    me=await api<Me>('POST',fresh?'signup':'login',{email:value('email').trim(),password:value('password'),
      ...(fresh?{org:value('org').trim(),name:value('name').trim()}:{})})
    history.replaceState(null,'','/teacher')
    await start()
  }catch(err){el('authError').textContent=(err as Error).message}
  finally{el<HTMLButtonElement>('authGo').disabled=false}
}

const days=()=>Math.ceil((me.org.until-Date.now())/864e5)
function account(){
  const left=days(),late=!me.org.active
  el('account').replaceChildren(
    h('button',{class:late?'late':'',onclick:billing},'Тариф «'+plans[me.org.plan].name+'» · '+(late?'закончился':plural(left,'день','дня','дней'))),
    h('a',{class:'button',href:'/builder'},'Свои задачи'),
    h('button',{onclick:people},'Учителя'),
    h('button',{onclick:password},'Сменить пароль'),
    h('button',{onclick:async()=>{await attempt(api('POST','logout'));location.href='/'}},'Выйти, '+me.user.name))
}
function sidebar(){
  el('groups').replaceChildren(...groups.map(g=>h('button',{'aria-current':String(g.id===view?.group.id),onclick:()=>select(g.id)},
    h('span',{},g.name+(g.archived?' (архив)':'')),h('small',{},g.students))))
}
async function select(id:number){
  store.set('fork-class:group',String(id))
  const next=await attempt(api<GroupView>('GET','groups/'+id))
  if(!next)return
  view=next
  drawn=''
  render()
}
async function reload(){
  const list=await attempt(api<{groups:GroupInfo[]}>('GET','groups'))
  if(!list)return
  groups=list.groups
  const wanted=view?.group.id??Number(store.get('fork-class:group'))
  const pick=groups.find(g=>g.id===wanted)??groups.find(g=>!g.archived)??groups[0]
  if(pick)await select(pick.id)
  else{view=undefined;drawn='';render()}
}

function cell(student:StudentRow,task:Task){
  const c=student.cells[task.id] as Cell|undefined
  const stuck=!!c&&!c.ok&&c.tries>=STUCK
  const text=!c?'Нет попыток':c.ok?'Решено, '+plural(c.tries,'попытка','попытки','попыток'):'Не решено, '+plural(c.tries,'попытка','попытки','попыток')+(c.error?'. '+c.error:'')
  return h('td',{},h('button',{class:!c?'':c.ok?'done':stuck?'stop':'tried',title:text,'aria-label':student.nick+', '+task.title+'. '+text,
    onclick:()=>review(student,task)},c?(c.ok?stars(c.stars):c.tries):'·'))
}
function render(){
  sidebar()
  const main=el('main')
  const banner=!me.org.active?h('div',{class:'banner bad'},'Тариф закончился. Данные и выгрузка доступны, проверка решений и вход новых учеников остановлены.',h('button',{class:'primary',onclick:billing},'Продлить')):
    me.org.plan==='trial'&&days()<=5?h('div',{class:'banner'},'Пробный период закончится через '+plural(days(),'день','дня','дней')+'.',h('button',{onclick:billing},'Выбрать тариф')):null
  if(!view){
    main.replaceChildren(...[banner,h('div',{class:'empty'},h('h2',{},'Создайте первую группу'),
      h('p',{},'Получите код из 6 знаков. Ученики вводят его на своих компьютерах и сразу решают задачи. Почта и установка не нужны.'),
      h('button',{class:'primary',onclick:()=>groupForm()},'Новая группа'))].filter(n=>n!==null))
    return
  }
  const {group,tasks,students}=view
  // Polling redraws only when data changed, so focus and scroll survive.
  // Relative times age even when nothing else changes.
  const key=JSON.stringify([view,me.org.active,Math.floor(Date.now()/60000)])
  if(key===drawn)return
  drawn=key
  const scroll=main.querySelector('.matrix')?.scrollLeft??0
  const stuck=students.flatMap(s=>tasks.flatMap(t=>{
    const c=s.cells[t.id] as Cell|undefined
    return c&&!c.ok&&c.tries>=STUCK?[{s,t,c}]:[]
  })).sort((a,b)=>b.c.last-a.c.last)
  const solved=(t:Task)=>students.filter(s=>s.cells[t.id]?.ok).length
  const head=h('div',{class:'top'},
    h('div',{},h('h1',{},group.name),h('p',{},plural(students.length,'ученик','ученика','учеников')+' · '+plural(tasks.length,'задача','задачи','задач'))),
    h('div',{class:'entry'},h('span',{class:'code'+(group.open?'':' closed'),title:group.open?'Код входа':'Вход закрыт'},group.code),
      h('button',{class:'primary',onclick:()=>project()},'Показать классу')))
  const bar=h('div',{class:'bar'},
    h('button',{onclick:lesson},'План урока'),
    h('button',{onclick:()=>groupForm(group)},'Задачи и название'),
    h('button',{onclick:async()=>{
      if(await attempt(api('PATCH','groups/'+group.id,{open:!group.open}))){toast(group.open?'Вход закрыт':'Вход открыт');await reload()}
    }},group.open?'Закрыть вход':'Открыть вход'),
    h('a',{class:'button',href:'/api/groups/'+group.id+'/report.csv',download:true},'Выгрузить в Excel'),
    h('button',{class:'danger',onclick:()=>remove(group)},'Удалить'))
  const body=students.length?[
    stuck.length?h('section',{class:'stuck'},h('h2',{},'Кому помочь'),...stuck.slice(0,6).map(({s,t,c})=>
      h('button',{onclick:()=>review(s,t)},h('b',{},s.nick),h('span',{},t.title),
        h('span',{},c.error||'Программа работает, но цель не достигнута: '+c.passed+' из '+c.total),h('em',{},plural(c.tries,'попытка','попытки','попыток'))))):null,
    h('div',{class:'matrix'},h('table',{},
      h('thead',{},h('tr',{},h('th',{},'Ученик'),...tasks.map((t,i)=>h('th',{title:t.title+' · '+t.topic},i+1)))),
      h('tbody',{},...students.map(s=>h('tr',{},h('th',{},h('button',{class:'quiet',style:'padding:0;min-height:30px;white-space:normal;text-align:left',onclick:()=>student(s)},s.nick),
        h('small',{},ago(s.lastSeen))),...tasks.map(t=>cell(s,t))))),
      h('tfoot',{},h('tr',{},h('th',{},'Решили'),...tasks.map(t=>h('td',{},solved(t)+'/'+students.length)))))),
    h('div',{class:'legend'},...[['#d3f3ea','решено'],['#fff1cd','есть попытки, число внутри'],['#ffdce1','три и больше без успеха']].map(([c,t])=>
      h('span',{},h('i',{style:'background:'+c}),t)),'Нажмите на клетку, чтобы увидеть код и повтор боя.')
  ]:[h('div',{class:'empty'},h('h2',{},'Ждём учеников'),
    h('p',{},'Пусть откроют '+location.host+'/play и введут код. Таблица обновится сама.'),
    h('span',{class:'code'},group.code),
    h('button',{onclick:()=>copy(play()+'?code='+group.code)},'Скопировать ссылку для входа'))]
  main.replaceChildren(...[banner,head,bar,...body].filter(n=>n!==null))
  const table=main.querySelector('.matrix')
  if(table)table.scrollLeft=scroll
}

// The projector screen keeps updating while it is open.
let screen:'code'|'board'|''=''
box.addEventListener('close',()=>{screen=''})
function total(s:StudentRow){
  const done=Object.values(s.cells).filter(c=>c.ok)
  return {nick:s.nick,solved:done.length,stars:done.reduce((n,c)=>n+c.stars,0),energy:done.reduce((n,c)=>n+c.energy,0)}
}
function project(next:'code'|'board'='code'){
  const {group,students,tasks}=view!
  const other=next==='code'?'board':'code'
  const swap=h('button',{onclick:()=>project(other)},next==='code'?'Показать рейтинг':'Показать код входа')
  if(next==='code')dialog('Вход в группу «'+group.name+'»',[h('p',{},'Откройте '+location.host+'/play'),h('span',{class:'code'},group.code),
    h('p',{class:'joined'},students.length?'Уже вошли: '+students.map(s=>s.nick).join(', '):'Ждём первого ученика'),
    h('div',{class:'row'},h('button',{onclick:()=>copy(play()+'?code='+group.code)},'Скопировать ссылку'),swap)],'show')
  else{
    const rows=students.map(total).filter(r=>r.solved).sort((a,b)=>b.stars-a.stars||b.solved-a.solved||a.energy-b.energy).slice(0,10)
    dialog('Рейтинг «'+group.name+'»',[rows.length?h('ol',{class:'ranks'},...rows.map(r=>h('li',{},h('b',{},r.nick),
      h('span',{class:'track'},h('i',{style:'width:'+Math.round(100*r.stars/(3*tasks.length))+'%'})),h('strong',{},r.stars)))):
      h('p',{},'Первая решённая задача откроет рейтинг.'),h('div',{class:'row'},swap)],'show')
  }
  screen=next
}
function lesson(){
  const {group,tasks}=view!
  dialog('План урока',[h('p',{},'45 минут. Время примерное, подстройте под группу.'),h('ol',{class:'plan'},...plan.map(t=>h('li',{},t))),
    ...lessons.map(l=>{
      const absent=missing(l.tasks,tasks)
      return h('details',{},h('summary',{},l.title),
        h('p',{},l.tasks.map(id=>'«'+(challenges.find(c=>c.id===id)?.title??id)+'»').join(', ')),
        h('p',{},h('b',{},'Начало. '),l.start),h('p',{},h('b',{},'Спросите. '),l.ask),h('p',{},h('b',{},'Если застряли. '),l.stuck),
        absent.length?h('button',{onclick:async()=>{
          if(await attempt(api('PATCH','groups/'+group.id,{tasks:[...group.tasks,...absent]}))){box.close();toast('Задачи выданы');await reload()}
        }},'Выдать задачи этого занятия'):h('small',{},'Задачи уже выданы группе.'))
    })])
}
async function groupForm(group?:GroupInfo){
  await stock()
  const name=h('input',{id:'groupName',maxlength:60,required:true,placeholder:'Например, 7Б или Python по средам'}) as HTMLInputElement
  if(group)name.value=group.name
  const picks=library.map(c=>{
    const input=h('input',{type:'checkbox',value:c.id}) as HTMLInputElement
    input.checked=group?group.tasks.includes(c.id):challenges.includes(c)
    return {input,row:h('label',{},input,c.title,h('small',{},c.topic))}
  })
  const all=h('button',{type:'button',onclick:()=>{
    const on=picks.some(p=>!p.input.checked)
    for(const p of picks)p.input.checked=on
  }},'Выбрать все или снять')
  const error=h('p',{class:'wrong',role:'alert'})
  const form=h('form',{onsubmit:async(e:Event)=>{
    e.preventDefault()
    const tasks=[...picks.filter(p=>p.input.checked).map(p=>p.input.value),
      ...missing(group?.tasks??[],library)]
    if(!tasks.length){error.textContent='Выберите хотя бы одну задачу.';return}
    try{
      const saved=await api<GroupInfo>(group?'PATCH':'POST',group?'groups/'+group.id:'groups',{name:name.value.trim(),tasks})
      box.close()
      store.set('fork-class:group',String(saved.id))
      view=undefined
      await reload()
      if(!group&&view)project()
    }catch(err){error.textContent=(err as Error).message}
  }},h('label',{},'Название',name),h('div',{class:'picks'},...picks.map(p=>p.row)),error,
    h('div',{class:'row'},h('button',{class:'primary'},group?'Сохранить':'Создать группу'),all,
      group&&h('button',{type:'button',onclick:async()=>{
        if(await attempt(api('PATCH','groups/'+group.id,{newCode:true}))){box.close();toast('Код заменён');await reload()}
      }},'Новый код входа')))
  dialog(group?'Настройка группы':'Новая группа',[form])
  name.focus()
}
function confirm(title:string,text:string,action:string,work:()=>Promise<unknown>){
  dialog(title,[h('p',{},text),h('div',{class:'row'},h('button',{class:'danger',onclick:async()=>{
    if(await attempt(work().then(()=>true))){box.close();await reload()}
  }},action),h('button',{onclick:()=>box.close()},'Отмена'))])
}
function remove(g:GroupInfo){
  confirm('Удалить «'+g.name+'»?','Вместе с группой исчезнут '+plural(g.students,'ученик','ученика','учеников')+' и все попытки. Вернуть их нельзя. Если отчёт ещё нужен, сначала выгрузите его.',
    'Удалить навсегда',async()=>{await api('DELETE','groups/'+g.id);view=undefined})
}
function student(s:StudentRow){
  const done=Object.values(s.cells).filter(c=>c.ok)
  dialog(s.nick,[h('p',{},'Решено '+done.length+', звёзд '+done.reduce((n,c)=>n+c.stars,0)+'. Был здесь '+ago(s.lastSeen)+'.'),
    h('div',{class:'row'},h('button',{onclick:async()=>{
      const out=await attempt(api<{key:string}>('POST','students/'+s.id+'/key'))
      if(out)dialog('Новый ключ: '+s.nick,[h('p',{},'Ученик вводит его вместе с кодом группы и своим именем. Старый ключ больше не работает.'),h('span',{class:'code'},out.key)])
    }},'Выдать новый ключ'),
    h('button',{class:'danger',onclick:()=>confirm('Удалить ученика «'+s.nick+'»?','Все его попытки исчезнут без возможности восстановления.','Удалить навсегда',()=>api('DELETE','students/'+s.id))},'Удалить ученика'))])
}

async function people(){
  const out=await attempt(api<{teachers:Me['user'][]}>('GET','teachers'))
  if(!out)return
  const owner=me.user.role==='owner',room=out.teachers.length<me.org.limits.teachers
  const field=(id:string,label:string,type='text')=>h('label',{},label,h('input',{id,type,required:true,minlength:type==='password'?8:undefined,maxlength:120,autocomplete:'off'}))
  const error=h('p',{class:'wrong',role:'alert'})
  const value=(id:string)=>el<HTMLInputElement>(id).value
  dialog('Учителя',[h('div',{class:'people'},...out.teachers.map(t=>h('div',{},h('span',{},t.name+' ',h('small',{},t.email)),
    owner&&t.id!==me.user.id&&h('button',{class:'danger',onclick:async()=>{if(await attempt(api('DELETE','teachers/'+t.id)))await people()}},'Убрать доступ')))),
    !owner?h('p',{},'Добавлять учителей может владелец кабинета.'):!room?h('p',{},'На вашем тарифе '+plural(me.org.limits.teachers,'учитель','учителя','учителей')+'. Больше доступно на тарифе «Школа».'):
      h('form',{onsubmit:async(e:Event)=>{
        e.preventDefault()
        try{await api('POST','teachers',{name:value('tName').trim(),email:value('tEmail').trim(),password:value('tPass')});await people()}
        catch(err){error.textContent=(err as Error).message}
      }},field('tName','Имя'),field('tEmail','Почта','email'),field('tPass','Временный пароль','password'),error,h('button',{class:'primary'},'Добавить учителя'))])
}
function password(){
  const error=h('p',{class:'wrong',role:'alert'}),value=(id:string)=>el<HTMLInputElement>(id).value
  dialog('Смена пароля',[h('form',{onsubmit:async(e:Event)=>{
    e.preventDefault()
    try{await api('POST','password',{old:value('pOld'),new:value('pNew')});box.close();toast('Пароль изменён, другие устройства отключены')}
    catch(err){error.textContent=(err as Error).message}
  }},h('label',{},'Старый пароль',h('input',{id:'pOld',type:'password',required:true,autocomplete:'current-password'})),
    h('label',{},'Новый пароль',h('input',{id:'pNew',type:'password',required:true,minlength:8,maxlength:200,autocomplete:'new-password'})),
    error,h('button',{class:'primary'},'Сменить пароль'))])
}
function billing(){
  const chosen=me.org.plan==='school'?'school':'solo'
  const option=(id:'solo'|'school')=>{
    const input=h('input',{type:'radio',name:'plan',value:id}) as HTMLInputElement
    input.checked=id===chosen
    return h('label',{},input,h('b',{},plans[id].name),h('span',{},plans[id].price+' '+plans[id].term),...plans[id].list.map(t=>h('small',{},t)))
  }
  const error=h('p',{class:'wrong',role:'alert'})
  const value=(id:string)=>el<HTMLInputElement>(id).value.trim()
  dialog('Тариф и счёт',[h('form',{onsubmit:async(e:Event)=>{
    e.preventDefault()
    try{
      await api('POST','billing',{plan:(e.target as HTMLFormElement).plan.value,company:value('bCompany'),inn:value('bInn')||undefined,contact:value('bContact'),comment:value('bNote')||undefined})
      dialog('Заявка принята',[h('p',{},'Пришлём счёт по указанному контакту. Тариф включится после оплаты, данные групп сохранятся.')])
    }catch(err){error.textContent=(err as Error).message}
  }},h('div',{class:'plans'},option('solo'),option('school')),
    h('label',{},'Кому выставить счёт',h('input',{id:'bCompany',required:true,maxlength:120,placeholder:'Название или ФИО'})),
    h('label',{},h('span',{},'ИНН ',h('small',{},'если есть')),h('input',{id:'bInn',inputmode:'numeric',maxlength:12})),
    h('label',{},'Куда прислать',h('input',{id:'bContact',required:true,maxlength:120,placeholder:'Почта или телефон'})),
    h('label',{},h('span',{},'Комментарий ',h('small',{},'необязательно')),h('input',{id:'bNote',maxlength:400})),
    error,h('button',{class:'primary'},'Запросить счёт'))])
}

// Attempt review replays the same deterministic scenes in the browser.
const pane=stage(el<HTMLCanvasElement>('field'),{end})
const viewer=codeEditor(el('source'),'',()=>{},()=>{},true)
let shown:{task:Task,source:string,scene:number}|undefined
function end(run:Run){
  const r=run.result()
  el('verdict').textContent=r.ok?'Сцена пройдена, энергии потрачено '+r.energy+'.':(r.error?r.error+'. ':'')+r.goals.filter(g=>!g.ok).map(g=>g.text+' (сейчас '+Math.round(g.value)+')').join('. ')
}
function replay(scene:number){
  if(!shown)return
  shown.scene=scene
  const c=library.find(c=>c.id===shown!.task.id)
  if(!c)return
  el('scenes').replaceChildren(...c.scenes.map((s,i)=>h('button',{'aria-pressed':String(i===scene),onclick:()=>replay(i)},s.name)))
  el('verdict').textContent=''
  el('note').textContent=''
  try{pane.start(compile(shown.source),c.scenes[scene])}
  catch(e){
    if(!(e instanceof LabError))throw e
    pane.stop()
    pane.show({version:4,ops:[]},c.scenes[scene])
    el('verdict').textContent='Строка '+e.line+' · '+e.message
  }
}
function put(source:string){
  viewer.dispatch({changes:{from:0,to:viewer.state.doc.length,insert:source}})
  shown!.source=source
  replay(shown!.scene)
}
async function review(s:StudentRow,task:Task){
  const out=await attempt(api<{tries:Try[]}>('GET','students/'+s.id+'/tries?task='+encodeURIComponent(task.id)))
  if(!out)return
  shown={task,source:'',scene:0}
  el('reviewTitle').textContent=s.nick+' · '+task.title
  const buttons=out.tries.map((t,i)=>h('button',{class:t.ok?'done':'',onclick:(e:Event)=>{
    for(const b of buttons)b.setAttribute('aria-current',String(b===e.currentTarget))
    put(t.source)
  },'aria-current':String(i===0)},h('span',{},new Date(t.created).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' '),
    t.ok?stars(t.stars):null,h('small',{},t.ok?'Энергия '+t.energy+', команд '+t.ops:t.error||'Пройдено '+t.passed+' из '+t.total)))
  el('tries').replaceChildren(...(buttons.length?buttons:[h('p',{},'Попыток пока нет. Можно посмотреть эталон.')]))
  el('solution').onclick=async()=>{
    const answer=await attempt(api<{source:string,note:string}>('GET','solutions/'+encodeURIComponent(task.id)))
    if(!answer)return
    for(const b of buttons)b.setAttribute('aria-current','false')
    put(answer.source)
    el('note').textContent=answer.note
  }
  el<HTMLDialogElement>('review').showModal()
  put(out.tries[0]?.source??library.find(c=>c.id===task.id)?.starter??'')
}
el('review').addEventListener('close',()=>{pane.stop();void refresh()})

async function refresh(){
  if(!view||document.hidden||document.querySelector('dialog[open]')&&!screen)return
  try{
    const id=view.group.id,next=await api<GroupView>('GET','groups/'+id)
    // The teacher may have opened another group meanwhile.
    if(view?.group.id!==id)return
    view=next
    const listed=groups.find(g=>g.id===view!.group.id)
    if(listed)Object.assign(listed,view.group)
    render()
    if(screen)project(screen)
  }catch{ /* the next poll retries */ }
}
setInterval(refresh,5000)
el('newGroup').onclick=()=>groupForm()
// Colleagues can add school tasks while this page is open.
async function stock(){
  const own=await attempt(api<{tasks:Challenge[]}>('GET','tasks'))
  if(own)library=[...challenges,...own.tasks]
}
async function start(){
  el('auth').hidden=true
  el('app').hidden=false
  account()
  await stock()
  await reload()
}
try{me=await api<Me>('GET','me');await start()}
catch{authMode();el('auth').hidden=false}
