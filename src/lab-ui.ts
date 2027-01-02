import {copyText} from './copy.ts'
import './lab.css'
import {Decoration,EditorView,lineNumbers,highlightActiveLine,keymap,drawSelection,type DecorationSet} from '@codemirror/view'
import {EditorState,StateEffect,StateField} from '@codemirror/state'
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands'
import {javascript} from '@codemirror/lang-javascript'
import {HighlightStyle,syntaxHighlighting,bracketMatching} from '@codemirror/language'
import {autocompletion,closeBrackets,completionStatus,type CompletionContext} from '@codemirror/autocomplete'
import {tags} from '@lezer/highlight'
import {HZ,type Kit} from './abilities.ts'
import {dashPreview,JUMP_WAIT,live as flying,nextMove,readProgram} from './lab.ts'
import {bots,createLab,step,type World} from './world.ts'
import {draw,record,aim,labCursor,resetCamera} from './view.ts'
import {Controls} from './controls.ts'
import {hear,unlock} from './audio.ts'
import {keep,loadShelf,storeShelf} from './programs.ts'
import {blockEditor} from './lab-blocks-ui.ts'
import {brief} from './lab-brief.ts'
import {kitCode} from './kit-code.ts'
import {written} from './lab-blocks.ts'
import {showWords} from './lab-words-ui.ts'
import type {Program} from './lab.ts'
import {alike,LENGTH,mirror,share,Sparring,type Row} from './sparring.ts'
import {Attempt,better,merge,readMarks,trials,TRIALS_KEY,type Mark,type Trial} from './trials.ts'

// Three ways to look at one program. The text stays its only source.
type View='code'|'blocks'|'words'
const el=(id:string)=>document.getElementById(id)!
const plural=new Intl.PluralRules('ru')
function text(id:string,value:string|number){
  const node=el(id)
  if(node.textContent!==String(value))node.textContent=String(value)
}
function complete(ctx:CompletionContext){
  const token=ctx.matchBefore(/[\w.]+/)
  if(!token&&!ctx.explicit)return null
  const source=ctx.state.doc.toString()
  const names=Array.from(source.matchAll(/\blet\s+(\w+(?:\s*,\s*\w+)*)/g),m=>m[1].split(/\s*,\s*/)).flat()
  const params=Array.from(source.matchAll(/on\.(tick|hit)\s*\(\s*(?:["'](?:Space|LMB|E)["']\s*,\s*)?\(?\s*(\w+)/g),m=>[m[1],m[2]])
  const ticks=params.filter(([event])=>event==='tick').map(([,name])=>name)
  const entries=['on.press','on.hold','on.release','on.tick','on.hit','projectile.create','input.cursor','self.dash','self.jump','speed','energy','angle','bounces',
    ...names.flatMap(n=>[n+'.alive',n+'.charge',n+'.launch']),
    ...params.flatMap(([event,p])=>(event==='hit'?['age','slow','poison','drain','split','burst']:['age','near']).map(key=>p+'.'+key)),
    ...[...names,...ticks].flatMap(n=>['turnToward','split','stop','nearest','incoming','burst','shoot','field','push'].map(key=>n+'.'+key))]
  return {from:token?.from??ctx.pos,options:[...new Set(entries)].map(label=>({label,type:label.includes('.')?'method':'property'}))}
}
const syntax=HighlightStyle.define([
  {tag:tags.keyword,color:'#c099ff'},{tag:tags.string,color:'#99e4ba'},
  {tag:tags.number,color:'#ffc176'},{tag:tags.comment,color:'#8295b4'},
  {tag:tags.propertyName,color:'#74d7ec'},{tag:tags.variableName,color:'#9ec6ff'},
  {tag:tags.operator,color:'#eea3d8'}
])

// Lines that work right now glow, so an author sees which event does what. The line of a
// refused command turns red for a moment.
const light=StateEffect.define<{ran:number[],failed:number}>()
const lights=StateField.define<DecorationSet>({
  create:()=>Decoration.none,
  update(set,tr){
    set=set.map(tr.changes)
    for(const effect of tr.effects)if(effect.is(light)){
      const {ran,failed}=effect.value,{doc}=tr.state
      const lines=[...new Set([...ran,failed])].filter(n=>n>0&&n<=doc.lines).sort((a,b)=>a-b)
      set=Decoration.set(lines.map(n=>Decoration.line({class:n===failed?'cm-failed':'cm-ran'}).range(doc.line(n).from)))
    }
    return set
  },
  provide:field=>EditorView.decorations.from(field)
})

export function laboratory(field:HTMLCanvasElement,compiler:typeof import('./lab-compiler.ts'),
  fight:(program:Program,name:string)=>void,note:(what:string)=>void=()=>{}){
  const {compile,LabError,samples,paramsOf}=compiler
  // Links select bundled examples by name only. Never accept source from the URL.
  const requested=new URLSearchParams(location.search).get('example')
  const initial=samples.findIndex(([name])=>name===requested)
  let shelf=loadShelf()
  // Restore the last session unless the link asks for a particular example.
  const safe=(source:string)=>{try{compile(source);return source}catch{return ''}}
  let working=initial<0?safe(shelf.working)||samples[0][1]:samples[initial][1],program=compile(working)
  let world=createLab(program,program.ops.some(op=>op.op==='field'))
  let acc=0,damage=0,message='',until=0,slow=false
  let compileError='',status='Код применён. Зажмите ЛКМ на поле.'
  let attempt:Attempt|undefined
  const stored=()=>{try{return readMarks(localStorage.getItem(TRIALS_KEY))}catch{return {}}}
  let marks:Record<string,Mark>=stored()
  // Programs that were in force before, the newest last. A draft is kept with the program
  // it was written over when somebody else's code takes its place.
  const past:{source:string,draft?:string,from?:View}[]=[]
  function keepPast(source:string,draft?:string,from?:View){
    past.push({source,draft,from})
    if(past.length>30)past.shift()
  }
  const controls=new Controls()
  // The buttons besides the mouse. On a phone they are pressed right here.
  const skills=([['Space','DashButton','Space','labSpace','labAction','labReady'],['E','ExtraButton','KeyE','labExtra','labExtraAction','labExtraReady']] as const)
    .map(([key,button,code,id,action,ready])=>({key,button,code,node:el(id),action,ready}))
  const select=el('labSample') as HTMLSelectElement
  // Own programs come first. A value starts with its list: m for mine, s for samples.
  const current=()=>editor.state.doc.toString()
  let chosen='',writing=0,sliding=false,shape:View='code',before=''
  function menu(){
    const group=(label:string,names:string[],letter:string)=>{
      const node=document.createElement('optgroup')
      node.label=label
      node.append(...names.map((name,i)=>new Option(name,letter+i)))
      return node
    }
    const custom=new Option('Свой код','custom')
    custom.disabled=true
    select.replaceChildren(...(shelf.saved.length?[group('Мои программы',shelf.saved.map(p=>p.name),'m')]:[]),
      group('Примеры',samples.map(([name])=>name),'s'),custom)
    pick()
  }
  function pick(){
    const source=current()
    const mine=shelf.saved.findIndex(p=>p.source===source),sample=samples.findIndex(([,s])=>s===source)
    select.value=mine>=0?'m'+mine:sample>=0?'s'+sample:'custom'
    if(mine>=0)chosen=shelf.saved[mine].name
    else if(sample>=0)chosen=''
    el('labDelete').hidden=!shelf.saved.some(p=>p.name===chosen)
  }
  function title(){
    if(shelf.saved.some(p=>p.name===chosen))return chosen
    return samples.find(([,s])=>s===working)?.[0]??'Свой код'
  }
  function remember(){
    clearTimeout(writing)
    // After an edit a reload should bring this work back, not the linked example.
    if(location.search)window.history.replaceState(null,'',location.pathname+location.hash)
    writing=window.setTimeout(()=>{
      const before=JSON.stringify(shelf.saved)
      shelf={...loadShelf(),working,draft:current()}
      storeShelf(shelf)
      // Another tab changed the list, so the positions in the menu are old.
      if(JSON.stringify(shelf.saved)!==before)menu()
    },250)
  }
  const editor=new EditorView({
    parent:el('labEditor'),doc:(initial<0&&shelf.draft)||working,
    extensions:[
      lights,lineNumbers(),highlightActiveLine(),history(),bracketMatching(),drawSelection(),
      EditorState.tabSize.of(2),javascript(),syntaxHighlighting(syntax),closeBrackets(),
      autocompletion({override:[complete]}),
      keymap.of([{key:'Mod-Enter',run:()=>{apply();return true}},...defaultKeymap,...historyKeymap,indentWithTab]),
      EditorView.contentAttributes.of({'aria-label':'Код способности JavaScript'}),
      EditorView.lineWrapping,
      EditorView.updateListener.of(update=>{
        if(!update.docChanged)return
        compileError=''
        pick();knobs();remember();refresh()
        if(shape==='words'||shape==='blocks'&&!sliding)showShape()
      })
    ]
  })
  function knobs(){
    // While a slider moves only its number changes, so keep the element under the finger.
    if(sliding)return
    let params:ReturnType<typeof paramsOf>=[]
    try{params=paramsOf(current())}catch{ /* the status line reports errors on apply */ }
    // In the blocks each of these sliders is already next to its command.
    el('labKnobs').hidden=shape==='blocks'||!params.length
    el('labKnobs').replaceChildren(...params.map(({name,value,min,max})=>{
      const row=document.createElement('label'),range=document.createElement('input'),out=document.createElement('b')
      Object.assign(range,{type:'range',min:String(min),max:String(max),step:'1',value:String(value)})
      range.setAttribute('aria-label',name)
      out.textContent=String(value)
      // One pull of a slider is one step back.
      let from=''
      range.oninput=()=>{
        const p=paramsOf(current()).find(q=>q.name===name)
        if(!p)return
        const clean=current()===working,next=current().slice(0,p.from)+range.value+current().slice(p.to)
        // A longer number can push a program over the size limit.
        const issue=clean&&problem(next)
        if(issue){
          range.value=out.textContent!
          status=issue;refresh()
          return
        }
        sliding=true
        editor.dispatch({changes:{from:p.from,to:p.to,insert:range.value}})
        sliding=false
        out.textContent=range.value
        // A slider acts at once. Edits of the code itself still wait for Apply.
        if(clean){
          from||=working
          live(name+' = '+range.value+'. Уже действует.')
        }
        if(shape==='blocks')showShape()
      }
      range.onchange=()=>{
        if(from&&from!==working)keepPast(from)
        from=''
        field.focus({preventScroll:true})
        refresh()
      }
      row.append(name,range,out)
      return row
    }))
  }
  function problem(source:string){
    try{compile(source);return ''}
    catch(e){
      if(!(e instanceof LabError))throw e
      return e.message
    }
  }
  function live(message:string){
    working=current()
    program=world.lab!.program=compile(working)
    dim()
    if(scene)stage()
    // A mark belongs to one program, so a trial starts again.
    if(attempt)reset()
    gestures()
    status=message
    remember();refresh()
  }
  const board=blockEditor(el('labBlocks'),current,(source,phase,lost)=>{
    if(phase==='settle'){
      if(before&&before!==working&&current()===working)keepPast(before)
      before=''
      refresh()
      return
    }
    const clean=current()===working,old=working
    sliding=phase==='slide'
    editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:source}})
    sliding=false
    if(!clean)return
    if(phase==='slide')before||=old
    else keepPast(old)
    live(lost?'Часть комментариев или param пропала. «Откатить» вернёт прежний код.':'Блоки изменены. Уже действует.')
  },reason=>{status=reason;refresh();text('labMessage',message=reason);until=performance.now()+2500})
  function showShape(){
    try{
      if(shape==='words')showWords(el('labWords'),compile(current()))
      else board.render()
      // The cards and the lines are new, so the light has to find them again.
      shown=''
    }
    catch(e){
      if(!(e instanceof LabError))throw e
      // Only a program with a mistake has no other shape. Its line is shown in the code.
      view('code');complain(e)
    }
  }
  function view(next:View){
    shape=next
    for(const [id,name] of [['labAsCode','code'],['labAsBlocks','blocks'],['labAsWords','words']])el(id).setAttribute('aria-pressed',String(shape===name))
    help(false);knobs()
    if(shape!=='code')showShape()
  }
  function complain(e:InstanceType<typeof LabError>){
    compileError='Строка '+e.line+' · '+e.message
    const {from,to}=editor.state.doc.line(Math.min(e.line,editor.state.doc.lines))
    editor.dispatch({selection:{anchor:from,head:to},scrollIntoView:true})
    editor.focus()
    refresh()
  }
  function refresh(){
    const dirty=editor.state.doc.toString()!==working
    const err=compileError||(!dirty&&world.lab!.error)
    text('labStatus',err||(dirty?'Черновик · на поле действует прежний код':status))
    el('labStatus').className=err?'error':dirty?'draft':'ok'
    const undo=el('labUndo') as HTMLButtonElement
    undo.disabled=!dirty&&!past.length
  }
  const worked=new Map<number,number>()
  let shown='',failed={line:0,until:0}
  // The lines belong to the program that ran them.
  function dim(){worked.clear();failed.until=0}
  function glow(now:number){
    const {ops}=world.lab!.program,clean=current()===working
    const on=[...worked].filter(([i,at])=>now-at<240&&ops[i]).map(([i])=>i)
    const line=clean&&now<failed.until?failed.line:0,key=clean?on.join()+'/'+line:''
    if(key===shown)return
    shown=key
    editor.dispatch({effects:light.of({ran:clean?on.map(i=>ops[i].line):[],failed:line})})
    for(const card of el('labBlocks').querySelectorAll<HTMLElement>('.block'))card.classList.toggle('ran',clean&&on.includes(Number(card.dataset.op)))
    for(const line of el('labWords').querySelectorAll<HTMLElement>('li'))
      line.classList.toggle('ran',clean&&line.dataset.ops!.split(',').some(i=>on.includes(Number(i))))
  }
  function release(){controls.clear()}
  function showBot(){
    const armed=world.lab!.armed
    el('labBot').hidden=!!attempt
    el('labBot').setAttribute('aria-pressed',String(armed))
    el('labBot').title=armed?'Остановить огонь бота':'Бот будет стрелять раз в 1,5 с'
  }
  function reset(armed=world.lab!.armed){
    if(scene)stage()
    release();dim()
    if(attempt)attempt=new Attempt(attempt.trial,program)
    world=attempt?.world??createLab(program,armed)
    showBot();showGoal()
    damage=acc=until=0
    resetCamera(world.heroes[0].p)
    gestures()
    refresh()
  }
  const trialBox=el('labTrials') as HTMLDialogElement
  const score=({ops,energy}:Mark)=>ops+' '+({one:'команда',few:'команды',many:'команд'} as Record<string,string>)[plural.select(ops)]+' · '+energy+' энергии'
  function choose(trial?:Trial){
    trialBox.close()
    if(trial&&trial!==attempt?.trial)note('Задача «'+trial.name+'»')
    attempt=trial&&new Attempt(trial,program)
    el('labHint').hidden=true
    reset(false)
    field.focus({preventScroll:true})
  }
  function listTrials(){
    release()
    marks=merge(marks,stored())
    el('labList').replaceChildren(...trials.map((trial,i)=>{
      const row=document.createElement('button'),name=document.createElement('b'),goal=document.createElement('span'),best=document.createElement('i')
      const mark=marks[trial.id]
      row.classList.toggle('solved',!!mark)
      row.classList.toggle('active',trial===attempt?.trial)
      name.textContent=(mark?'✓ ':i+1+'. ')+trial.name
      goal.textContent=trial.goal
      best.textContent=mark?'Лучшее: '+score(mark):''
      row.append(name,goal,best)
      row.onclick=()=>choose(trial)
      return row
    }))
    if(!trialBox.open)trialBox.showModal()
  }
  function showGoal(){
    el('labTasks').hidden=el('labSpar').hidden=!!attempt
    el('labGoal').hidden=!attempt
    el('labWalk').hidden=!!attempt?.trial.still
    text('labSolved',Object.keys(marks).length+' / '+trials.length)
    if(!attempt)return
    const {trial,mark,progress,run}=attempt
    text('labTrial',trial.name)
    text('labTask',trial.goal)
    el('labGoal').classList.toggle('solved',!!mark)
    // A small screen drops the words after the first shot.
    el('labGoal').classList.toggle('busy',world.lab!.used>0)
    el('labBar').hidden=!trial.unit&&!mark
    el('labStep').style.width=Math.min(100,100*(mark?1:progress/trial.total))+'%'
    text('labResult',mark?'Решено: '+score(mark):trial.waits&&!run.ticks?'Начнётся с первым нажатием':attempt.status)
    el('labTip').hidden=!!mark
    el('labAgain').hidden=el('labNext').hidden=!mark
  }
  function win(mark:Mark){
    const {id,name}=attempt!.trial
    // Another tab may have solved something as well.
    marks=merge(marks,stored())
    marks[id]=better(marks[id],mark)
    try{localStorage.setItem(TRIALS_KEY,JSON.stringify(marks))}catch{ /* the mark stays until the page reloads */ }
    note('Решена «'+name+'»: '+score(mark))
  }
  el('labTasks').onclick=el('labAll').onclick=listTrials
  el('labFree').onclick=el('labLeave').onclick=()=>choose()
  el('labAgain').onclick=()=>choose(attempt!.trial)
  el('labNext').onclick=()=>{
    // The next unsolved goal after this one, then from the beginning.
    const at=trials.indexOf(attempt!.trial),order=[...trials.slice(at+1),...trials.slice(0,at)]
    const next=order.find(t=>!marks[t.id])
    if(next)choose(next)
    else listTrials()
  }
  el('labTip').onclick=()=>{
    text('labHint',attempt!.trial.hint)
    el('labHint').hidden=!el('labHint').hidden
    field.focus({preventScroll:true})
  }
  // The same duels before and after an edit show whether it made the program stronger.
  const duelBox=el('labDuels') as HTMLDialogElement
  let duels:Sparring|undefined,former:Sparring|undefined
  function duelRow(node:HTMLElement,row:Row,old?:Row){
    const {wins,dealt,taken}=share(row),change=old&&duels!.finished?wins-share(old).wins:0
    const [name,bar,delta,damage]=['span','span','b','span'].map(tag=>document.createElement(tag))
    const track=document.createElement('i'),fill=document.createElement('i'),value=document.createElement('b')
    name.textContent=row.name
    track.className='labTrack'
    fill.style.width=wins+'%'
    value.textContent=wins+'%'
    track.append(fill);bar.append(track,value)
    delta.textContent=change?(change>0?'+':'−')+Math.abs(change):''
    delta.className=change>0?'up':'down'
    damage.textContent=dealt+' : '+taken
    damage.title='Нанесено и получено'
    node.replaceChildren(name,bar,delta,damage)
    if(!duels!.finished||!duels!.rows.includes(row))return
    const play=document.createElement('button')
    play.textContent='▶'
    play.title=row.lost===undefined?'Показать дуэль':'Показать проигранную дуэль'
    play.setAttribute('aria-label',play.title+' с «'+row.name+'»')
    play.onclick=()=>stage(duels!.rows.indexOf(row))
    node.append(play)
  }
  // One of the counted duels on the field, with the same start and the same end.
  let scene:{world:World,right:boolean,row:number,left:number}|undefined
  const seen=()=>scene!.right?mirror(scene!.world):scene!.world
  function stage(row?:number){
    scene=row===undefined?undefined:{...duels!.again(row),row,left:LENGTH}
    el('lab').classList.toggle('showing',!!scene)
    el('labShow').hidden=!scene
    release();dim()
    acc=until=0
    if(!scene)return
    duelBox.close()
    seen().codes![0].ran=[]
    resetCamera(seen().heroes[0].p)
    text('labShowName','Вы против «'+duels!.rows[scene.row].name+'»')
    field.focus({preventScroll:true})
  }
  function perform(dt:number,now:number){
    const {world,row}=scene!,code=seen().codes![0]
    const over=()=>scene!.left<=0||world.heroes.some(h=>h.dead)
    acc+=dt*HZ
    while(acc>=1){
      acc--
      if(over())continue
      const {error}=code
      step(world,bots(world,true))
      scene!.left--
      for(const i of code.ran!)worked.set(i,now)
      if(code.error&&code.error!==error){message=code.error;until=now+1200}
      const w=seen()
      record(w);hear(w)
    }
    glow(now)
    const end=over(),w=seen(),[me,rival]=w.heroes
    text('labShowState',!end?'Обеими программами управляет пилот ботов':me.hp===rival.hp?'Ничья':
      me.hp>rival.hp?'Победа. У вас осталось '+me.hp:'Поражение. У соперника осталось '+rival.hp)
    text('labCharge',Math.floor(me.energy))
    el('labFill').style.width=me.energy+'%'
    text('labSpent',code.spent)
    text('labCount',w.shots.filter(s=>!s.owner).length)
    text('labDamage',100-rival.hp)
    text('labBlocked',code.blocked)
    el('labDefense').hidden=!code.blocked
    text('labMessage',now<until?message:'')
    // Drawn like the range, without the zone and the map of the round.
    draw({...w,range:true,lab:code,caption:duels!.rows[row].name,flip:scene!.right},dt,w.tick/HZ,false,null,end?1:acc)
  }
  el('labShowAgain').onclick=()=>stage(scene!.row)
  function table(){stage();showDuels();duelBox.showModal()}
  el('labShowBack').onclick=table
  function showDuels(){
    const {rows,sum,finished,done,total}=duels!
    const list=el('labRivals')
    if(list.childElementCount!==rows.length)list.replaceChildren(...rows.map(()=>{
      const node=document.createElement('div')
      node.className='duelRow'
      return node
    }))
    rows.forEach((row,i)=>duelRow(list.children[i] as HTMLElement,row,former?.rows[i]))
    duelRow(el('labTotal'),sum,former?.sum)
    const before=former&&share(former.sum)
    text('labDuelsNote',!finished?'Идут дуэли: '+done+' из '+total:
      before?'Прошлая программа: победы '+before.wins+'%, урон '+before.dealt+' : '+before.taken+'. Маленькая разница, особенно в одной строке, бывает случайной.':
      'Измените код и проверьте ещё раз, здесь появится разница.')
    showShare()
  }
  // The number on the button belongs to the program in force.
  function showShare(){text('labShare',duels?.finished&&alike(duels.program,program)?share(duels.sum).wins+'%':'')}
  el('labSpar').onclick=()=>{
    if(current()!==working&&!apply())return
    release()
    if(!duels||!alike(duels.program,program)){
      // An unfinished check is no good for comparison.
      if(duels?.finished)former=duels
      duels=new Sparring(program,compiler.rivals())
    }
    text('labDuelsHint','«'+title()+'» играет по '+duels.total/duels.rivals.length+' коротких дуэлей с каждым. Ею управляет пилот ботов: он целится и уклоняется, но вашей задумки не знает.')
    showDuels()
    duelBox.showModal()
  }
  el('labDuelsBack').onclick=()=>duelBox.close()
  el('labDuelsFight').onclick=()=>{duelBox.close();fight(program,title())}
  // Half of a frame goes to the duels, so the page stays responsive.
  function runDuels(){
    if(!duelBox.open||!duels||duels.finished)return
    const end=performance.now()+8
    do duels.next()
    while(!duels.finished&&performance.now()<end)
    showDuels()
    if(duels.finished)note('Дуэли «'+title()+'»: '+share(duels.sum).wins+'%')
  }
  // Commands that wait for the second press of a button. Its caption follows the field.
  type Op=Program['ops'][number]
  let again:[id:string,op:Op][]=[]
  const verbs:Partial<Record<Op['op'],string>>={burst:'Взорвать',jump:'Прыгнуть',launch:'Выстрелить',split:'Разделить',stop:'Остановить'}
  function captions(){
    if(!again.length)return
    const names=flying(world.shots,0)
    for(const [id,op] of again)text(id,names.has(op.alive!)?verbs[op.op]??'Ещё раз':
      program.ops.some(o=>o.op==='stop'&&o.gone===op.alive)?'Поставить':'Запустить')
  }
  // Tell the player which buttons this program uses.
  function gestures(){
    showShare()
    status='Код применён. Зажмите ЛКМ на поле.'
    const mouseOps=program.ops.filter(op=>op.key===undefined||op.key==='LMB')
    const uses=skills.map(skill=>({...skill,ops:program.ops.filter(op=>op.key===skill.key&&op.event!=='tick'&&op.event!=='hit')}))
    const onRelease=mouseOps.find(op=>op.event==='release')
    const mouse=mouseOps.some(op=>op.key&&op.event!=='tick'&&op.event!=='hit')
    el('labMouse').hidden=!mouse
    for(const {node,ops} of uses)node.hidden=!ops.length
    el('labRelease').hidden=!onRelease
    text('labRelease',onRelease?.op==='launch'?'Отпустите для выстрела':onRelease?.op==='stop'?'Отпустите для остановки':
      onRelease?.op==='split'?'Отпустите для разделения':'Отпустите для действия')
    const hold=mouseOps.some(op=>op.event==='hold')
    text('labGesture',hold?'Зажмите и ведите к цели':'Выстрел')
    if(!hold)status='Код применён. Нажмите ЛКМ на поле.'
    const second=(list:Op[])=>list.find(op=>op.event==='press'&&op.alive!==undefined)
    if(mouseOps.some(op=>op.op==='charge'))text('labGesture','Зажмите для зарядки')
    else if(mouseOps.some(op=>op.event==='hold'&&op.op==='create'))text('labGesture','Зажмите для очереди')
    else if(mouseOps.some(op=>op.op==='push'&&op.force<0))text('labGesture','Бросьте воронку рядом с ботом')
    else if(mouseOps.some(op=>op.op==='turn'&&op.incoming))text('labGesture','Запустите навстречу выстрелу')
    else if(mouseOps.some(op=>op.op==='field'))text('labGesture',onRelease?'Удерживайте для броска':'Разверните щит')
    else if(mouseOps.some(op=>op.op==='turn'&&op.home))text('labGesture','Бросьте и отойдите в сторону')
    else if(mouseOps.some(op=>op.op==='shoot'))text('labGesture','Отправьте дрона к мишеням')
    else if(mouseOps.some(op=>op.op==='stop')&&mouseOps.some(op=>op.near!==undefined))text('labGesture','Поставьте мину на пути бота')
    else if(mouseOps.some(op=>op.op==='turn'&&op.nearest!==undefined))text('labGesture','Стреляйте чуть в сторону от цели')
    else if(mouseOps.some(op=>op.op==='turn'&&op.event==='tick'&&op.nearest===undefined))text('labGesture','Выстрелите и ведите курсором')
    else if(mouseOps.some(op=>op.after!==undefined))text('labGesture','Запустите снаряд с таймером')
    else if(mouseOps.some(op=>op.op==='dash'))text('labGesture','Рывок')
    else if(mouseOps.some(op=>op.op==='jump'))text('labGesture','Прыжок к снаряду')
    again=([['labGesture',second(mouseOps)],...uses.map(({action,ops})=>[action,second(ops)] as const)] as const).flatMap(([id,op])=>op?[[id,op] as [string,Op]]:[])
    if(again.length)status='Нажмите ЛКМ, а потом ещё раз.'
    // Space is explained first, so its line stays when both are in use.
    for(const {key,action,ops} of [...uses].reverse())if(ops.length){
      const dash=ops.find(op=>op.op==='dash')
      const leap=ops.find(op=>op.op==='jump')
      const charge=ops.some(op=>op.op==='charge')
      const pull=ops.find(op=>op.op==='push'&&op.event==='hold')
      const releaseOnly=ops.every(op=>op.event==='release')
      text(action,dash?(dash.event==='release'?'Рывок при отпускании':'Рывок'):leap?(leap.event==='release'?'Прыжок при отпускании':'Прыжок к снаряду'):charge?'Зарядка':
        pull?.op==='push'?(pull.force<0?'Держите, чтобы тянуть':'Держите, чтобы толкать'):ops.some(op=>op.op==='field')?'Щит':releaseOnly?'Отпустите':'Навык')
      status=second(ops)?'Нажмите '+key+', а потом ещё раз.':charge?'Удерживайте '+key+' рядом со снарядом.':leap?.event==='release'?'Удерживайте '+key+' хотя бы '+String(JUMP_WAIT/HZ).replace('.',',')+' с и отпустите.':
        releaseOnly?'Зажмите '+key+', прицельтесь и отпустите.':'Код применён. Нажмите '+key+' на поле.'
    }
    if(mouse&&uses.every(({ops})=>ops.length))status='Код применён. Работают ЛКМ, Space и E.'
    captions()
  }
  function help(show:boolean){
    el('labHelp').setAttribute('aria-expanded',String(show))
    el('labDocs').hidden=!show
    for(const [id,name] of [['labEditor','code'],['labBlocks','blocks'],['labWords','words']])el(id).hidden=show||shape!==name
    if(!show&&shape==='code')editor.requestMeasure()
  }
  function setSource(source:string){
    help(false)
    editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:source},selection:{anchor:0},scrollIntoView:true})
  }
  function apply(record=true){
    help(false)
    const source=editor.state.doc.toString()
    try{program=compile(source)}
    catch(e){
      if(!(e instanceof LabError))throw e
      view('code')
      complain(e)
      return
    }
    compileError=''
    const preset=source!==working&&samples.some(([,s])=>s===source)
    if(source!==working){
      if(record)keepPast(working)
      working=source
    }
    remember()
    reset(preset?program.ops.some(op=>op.op==='field'):world.lab!.armed)
    field.focus({preventScroll:true})
    return true
  }
  // source is the program the player came with. A visit to the Lab may have left another one.
  // A rival is shown in words, because whoever has just lost to him may not read code.
  function bring(name:string,code:string,source:string,as:View){
    const draft=current()===working?undefined:current()
    if(source!==working)keepPast(working)
    keepPast(source,draft,shape)
    // Somebody else's code is for looking at, not for the current trial, and it has no saved name.
    attempt=undefined
    chosen=''
    view('code')
    setSource(code)
    apply(false)
    view(as)
    status='Код «'+name+'» применён. До перезагрузки «Откатить» вернёт ваш код'+(draft===undefined?'':' и черновик')+'.'
    refresh()
  }
  select.onchange=()=>{
    const index=Number(select.value.slice(1))
    setSource(select.value[0]==='m'?shelf.saved[index].source:samples[index][1])
    select.blur()
  }
  const box=el('labDialog') as HTMLDialogElement,name=el('labName') as HTMLInputElement
  // The menu may change under an open dialog, so remember what the question was about.
  let removing=false,doomed='',doomedText=''
  function ask(remove:boolean){
    removing=remove
    doomed=chosen
    doomedText=shelf.saved.find(p=>p.name===doomed)?.source??''
    text('labDialogTitle',remove?'Удалить «'+chosen+'»?':'Сохранить программу')
    text('labDialogHint',remove?'Код останется в редакторе, пока вы его не замените.':'Программа хранится в этом браузере. Такое же название перезапишет прежнюю.')
    text('labConfirm',remove?'Удалить':'Сохранить')
    el('labNameLabel').hidden=remove
    name.value=chosen
    release()
    box.showModal()
    if(!remove)name.select()
  }
  el('labSave').onclick=()=>ask(false)
  el('labDelete').onclick=()=>ask(true)
  el('labCancel').onclick=()=>box.close()
  ;(el('labForm') as HTMLFormElement).onsubmit=e=>{
    e.preventDefault()
    // Read again, another tab may have added programs.
    const next={...loadShelf(),working,draft:current()}
    let issue=''
    if(removing){
      const now=next.saved.find(p=>p.name===doomed)
      if(now&&now.source!==doomedText){
        doomedText=now.source
        text('labDialogHint','В другой вкладке сохранили новую версию этой программы. Нажмите ещё раз, чтобы удалить и её.')
        return
      }
      next.saved=next.saved.filter(p=>p!==now)
    }
    else issue=keep(next,name.value,current())
    issue||=storeShelf(next)
    if(issue){text('labDialogHint',issue);return}
    shelf=next
    const kept=name.value.trim()
    status=removing?'Программа удалена.':'Сохранено как «'+kept+'».'
    chosen=removing?'':kept
    box.close()
    menu();refresh()
  }
  el('labAsCode').onclick=()=>view('code')
  el('labAsBlocks').onclick=()=>view('blocks')
  el('labAsWords').onclick=()=>view('words')
  el('labFight').onclick=()=>{if(apply())fight(program,title())}
  el('labApply').onclick=()=>apply()
  el('labBrief').onclick=async()=>{
    const words=brief(current(),compileError||world.lab!.error,attempt?.trial.goal)
    const copied=await copyText(words,el('labDocs'))
    text('labBrief',copied?'Скопировано. Вставьте в чат с ИИ':'Браузер не разрешил копирование')
    setTimeout(()=>text('labBrief','Скопировать описание для ИИ'),2500)
  }
  for(const {node,button} of skills)node.onclick=e=>{if(e.detail===0)controls.taps.add(button)}
  el('labBot').onclick=()=>{
    world.lab!.armed=!world.lab!.armed
    showBot()
    field.focus({preventScroll:true})
  }
  el('labSlow').onclick=()=>{
    slow=!slow
    el('labSlow').setAttribute('aria-pressed',String(slow))
    text('labSpeed',slow?'0,25×':'1×')
    el('labSlow').title=slow?'Вернуть обычную скорость':'Замедлить время в 4 раза'
    field.focus({preventScroll:true})
  }
  el('labReset').onclick=()=>{reset();field.focus({preventScroll:true})}
  el('labHelp').onclick=()=>help(!!el('labDocs').hidden)
  el('labUndo').onclick=()=>{
    if(editor.state.doc.toString()!==working){setSource(working);refresh()}
    else if(past.length){
      const {source,draft,from}=past.pop()!
      if(draft!==undefined||from)view('code')
      setSource(source)
      apply(false)
      if(draft!==undefined)setSource(draft)
      // Back to the own program in the shape it was left in. A draft may not compile.
      else if(from)view(from)
    }
  }
  function keydown(e:KeyboardEvent){
    if(box.open||trialBox.open||duelBox.open)return
    if((e.ctrlKey||e.metaKey)&&e.code==='Enter'){e.preventDefault();apply();return}
    if(e.code==='Escape'){
      if(completionStatus(editor.state))return
      e.preventDefault()
      if(!el('labDocs').hidden)help(false)
      else if(scene)table()
      else el('labExit').click()
      return
    }
    if(editor.hasFocus||e.ctrlKey||e.metaKey||e.altKey)return
    // Space presses a focused button, and a list jumps to the letter E.
    const skill=skills.find(({code,node})=>code===e.code&&!node.hidden)
    if(skill&&!(e.target instanceof HTMLSelectElement||skill.key==='Space'&&e.target instanceof HTMLButtonElement)){
      e.preventDefault()
      if(!e.repeat){unlock();controls.press(skill.code)}
    }else if(['KeyW','KeyA','KeyS','KeyD'].includes(e.code)){
      e.preventDefault();controls.held.add(e.code)
    }
  }
  editor.contentDOM.addEventListener('focus',release)
  function frame(dt:number,now:number){
    runDuels()
    if(slow)dt/=4
    if(scene){perform(dt,now);return}
    acc+=dt*HZ
    let lab=world.lab!
    while(acc>=1){
      const last=lab.notice,error=lab.error
      const act=controls.sample(aim(),0,false,world.heroes[0].p,labCursor()),solved=!!attempt?.mark
      if(attempt)attempt.step(act)
      else step(world,{0:act})
      for(const i of lab.ran!)worked.set(i,now)
      if(lab.error&&lab.error!==error)failed={line:Number(/^Строка (\d+)/.exec(lab.error)?.[1]??0),until:now+700}
      record(world);hear(world)
      for(const effect of world.effects){
        if(effect.kind==='hit'&&effect.source===0)damage+=effect.amount??0
      }
      if(error!==lab.error||last!==lab.notice||world.effects.some(e=>!e.id&&['shot','split','block','dash','jump'].includes(e.kind))){
        message=lab.error||lab.notice
        until=now+1700
        if(!lab.error)status=message||'Код применён'
        refresh()
      }
      if(last===lab.notice&&world.effects.some(e=>e.kind==='hit'&&e.source===0||e.kind==='wall'&&!e.id)&&!world.shots.length&&!lab.error&&
        !world.effects.some(e=>e.kind==='split')&&last.startsWith('Запуск')){
        status=world.effects.some(e=>e.kind==='hit'&&e.source===0)?'Попадание · общий урон '+damage:'Снаряд попал в стену'
        refresh()
      }
      acc--
      if(attempt?.mark&&!solved)win(attempt.mark)
      if(attempt?.lost){
        const reason=attempt.lost
        reset()
        lab=world.lab!
        message=reason+'. Новая попытка.';until=now+2400
        break
      }
    }
    glow(now)
    if(attempt)showGoal()
    captions()
    const me=world.heroes[0],energy=me.energy
    const input={...controls.direction(),aim:controls.touch.aim??aim(),fire:lab.down,dash:lab.spaceDown}
    for(const {key,button,code,node,ready} of skills){
      if(node.hidden)continue
      const preview=dashPreview(program,me.p,input,world.shots,key==='E'?lab.extraDown:lab.spaceDown,key)
      const wait=Math.max(me.dashCool,preview?.wait??0),cooling=!!preview&&wait>0
      text(ready,!preview?'':cooling?(Math.ceil(wait*10/HZ)/10).toFixed(1).replace('.',',')+' с':
        preview.length<1?'Стена':'⚡ '+preview.total)
      node.classList.toggle('wait',cooling)
      node.classList.toggle('empty',!!preview&&!cooling&&(preview.length<1||energy<preview.total))
      node.classList.toggle('pressed',controls.held.has(button)||controls.held.has(code))
    }
    text('labCharge',Math.floor(energy))
    el('labFill').style.width=energy+'%'
    text('labSpent',lab.spent)
    text('labCount',world.shots.filter(s=>!s.owner).length)
    text('labBlocked',lab.blocked)
    el('labDefense').hidden=!lab.armed&&!lab.blocked
    text('labDamage',damage)
    text('labMessage',now<until?message:'')
    draw(world,dt,world.tick/HZ,true,null,acc,nextMove(lab,me.p,input,world.shots),controls.touch)
  }
  menu()
  knobs()
  reset()
  return {frame,company:()=>compiler.company(loadShelf().saved.filter(p=>p.source!==working)),get source(){return working},
    openSample(name:string,source:string,own?:string){
      const code=own??samples.find(([label])=>label===name)?.[1]
      if(code)bring(name,code,source,'words')
    },
    // The host only passes this program on, so check it like any other data from outside.
    openProgram(name:string,data:unknown){
      const program=readProgram(data),text=typeof program==='string'?'':written(program)
      if(text)bring(name,text,working,'words')
    },
    // A rival of the ladder by the name of a sample or by its own text.
    rival:(name:string,source=samples.find(([label])=>label===name)![1])=>({name,program:compile(source)}),
    openKit(kit:Kit){bring(kit.name,kitCode(kit),working,'code')},
    get program(){return program},get title(){return title()},keydown,controls,keyup:(key:string)=>controls.release(key),
    open:()=>{resetCamera(world.heroes[0].p);editor.requestMeasure()}}
}
