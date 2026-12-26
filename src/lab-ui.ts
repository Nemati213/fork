import './lab.css'
import {EditorView,lineNumbers,highlightActiveLine,keymap,drawSelection} from '@codemirror/view'
import {EditorState} from '@codemirror/state'
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands'
import {javascript} from '@codemirror/lang-javascript'
import {HighlightStyle,syntaxHighlighting,bracketMatching} from '@codemirror/language'
import {autocompletion,closeBrackets,completionStatus,type CompletionContext} from '@codemirror/autocomplete'
import {tags} from '@lezer/highlight'
import {HZ} from './abilities.ts'
import {dashPreview} from './lab.ts'
import {createLab,step} from './world.ts'
import {draw,record,aim,labCursor,mouse,resetCamera} from './view.ts'
import {hear,unlock} from './audio.ts'

const el=(id:string)=>document.getElementById(id)!
function text(id:string,value:string|number){
  const node=el(id)
  if(node.textContent!==String(value))node.textContent=String(value)
}
function complete(ctx:CompletionContext){
  const token=ctx.matchBefore(/[\w.]+/)
  if(!token&&!ctx.explicit)return null
  const source=ctx.state.doc.toString()
  const names=Array.from(source.matchAll(/\blet\s+(\w+(?:\s*,\s*\w+)*)/g),m=>m[1].split(/\s*,\s*/)).flat()
  const params=Array.from(source.matchAll(/on\.tick\s*\(\s*(?:["'](?:Space|LMB)["']\s*,\s*)?\(?\s*(\w+)/g),m=>m[1])
  const entries=['on.press','on.hold','on.release','on.tick','projectile.create','input.cursor','self.dash','speed','energy',
    ...params.flatMap(p=>[p+'.age',p+'.near']),
    ...new Set([...names,...params].flatMap(n=>['turnToward','split','stop','nearest','incoming','burst','shoot','field'].map(key=>n+'.'+key)))]
  return {from:token?.from??ctx.pos,options:entries.map(label=>({label,type:label.includes('.')?'method':'property'}))}
}
const syntax=HighlightStyle.define([
  {tag:tags.keyword,color:'#c099ff'},{tag:tags.string,color:'#99e4ba'},
  {tag:tags.number,color:'#ffc176'},{tag:tags.comment,color:'#8295b4'},
  {tag:tags.propertyName,color:'#74d7ec'},{tag:tags.variableName,color:'#9ec6ff'},
  {tag:tags.operator,color:'#eea3d8'}
])

export function laboratory(field:HTMLCanvasElement,compiler:typeof import('./lab-compiler.ts')){
  const {compile,LabError,samples}=compiler
  // Links select bundled examples by name only. Never accept source from the URL.
  const requested=new URLSearchParams(location.search).get('example')
  const initial=Math.max(0,samples.findIndex(([name])=>name===requested))
  let working=samples[initial][1],previous='',program=compile(working)
  let world=createLab(program,program.ops.some(op=>op.op==='field'))
  let acc=0,down=false,queued=false,damage=0,message='',until=0,slow=false
  let compileError='',status='Код применён. Зажмите ЛКМ на поле.'
  const keys=new Set<string>()
  const space=el('labSpace')
  let spaceQueued=false,spacePointer=false,cancelHeld=false
  const select=el('labSample') as HTMLSelectElement
  samples.forEach(([name],i)=>select.add(new Option(name,String(i))))
  select.value=String(initial)
  select.add(new Option('Свой код','custom',false,false))
  select.options[samples.length].disabled=true
  const editor=new EditorView({
    parent:el('labEditor'),doc:working,
    extensions:[
      lineNumbers(),highlightActiveLine(),history(),bracketMatching(),drawSelection(),
      EditorState.tabSize.of(2),javascript(),syntaxHighlighting(syntax),closeBrackets(),
      autocompletion({override:[complete]}),
      keymap.of([{key:'Mod-Enter',run:()=>{apply();return true}},...defaultKeymap,...historyKeymap,indentWithTab]),
      EditorView.contentAttributes.of({'aria-label':'Код способности JavaScript'}),
      EditorView.lineWrapping,
      EditorView.updateListener.of(update=>{
        if(!update.docChanged)return
        compileError=''
        const source=update.state.doc.toString()
        const index=samples.findIndex(([,s])=>s===source)
        select.value=index<0?'custom':String(index)
        refresh()
      })
    ]
  })
  function refresh(){
    const dirty=editor.state.doc.toString()!==working
    const err=compileError||(!dirty&&world.lab!.error)
    text('labStatus',err||(dirty?'Черновик · на поле действует прежний код':status))
    el('labStatus').className=err?'error':dirty?'draft':'ok'
    const undo=el('labUndo') as HTMLButtonElement
    undo.disabled=!dirty&&!previous
  }
  function release(){
    keys.clear()
    down=queued=false
    spacePointer=spaceQueued=false
    // Focus changes cancel a held action, including abilities bound to release.
    cancelHeld=true
  }
  function showBot(){
    const armed=world.lab!.armed
    el('labBot').setAttribute('aria-pressed',String(armed))
    el('labBot').title=armed?'Остановить огонь бота':'Бот будет стрелять раз в 1,5 с'
  }
  function reset(armed=world.lab!.armed){
    release()
    world=createLab(program,armed)
    showBot()
    damage=acc=until=0
    resetCamera(world.heroes[0].p)
    status='Код применён. Зажмите ЛКМ на поле.'
    const mouseOps=program.ops.filter(op=>op.key!=='Space')
    const spaceOps=program.ops.filter(op=>op.key==='Space'&&op.event!=='tick')
    const onRelease=mouseOps.find(op=>op.event==='release')
    el('labMouse').hidden=!mouseOps.some(op=>op.event!=='tick')
    space.hidden=!spaceOps.length
    el('labRelease').hidden=!onRelease
    text('labRelease',onRelease?.op==='stop'?'Отпустите для остановки':
      onRelease?.op==='split'?'Отпустите для разделения':'Отпустите для действия')
    const hold=mouseOps.some(op=>op.event==='hold')
    text('labGesture',hold?'Зажмите и ведите к цели':'Выстрел')
    if(!hold)status='Код применён. Нажмите ЛКМ на поле.'
    if(mouseOps.some(op=>op.op==='turn'&&op.incoming))text('labGesture','Запустите навстречу выстрелу')
    else if(mouseOps.some(op=>op.op==='field'))text('labGesture',onRelease?'Удерживайте для броска':'Разверните щит')
    else if(mouseOps.some(op=>op.op==='shoot'))text('labGesture','Отправьте дрона к мишеням')
    else if(mouseOps.some(op=>op.op==='stop')&&mouseOps.some(op=>op.near!==undefined))text('labGesture','Поставьте мину на пути бота')
    else if(mouseOps.some(op=>op.op==='turn'&&op.nearest!==undefined))text('labGesture','Стреляйте чуть в сторону от цели')
    else if(mouseOps.some(op=>op.after!==undefined))text('labGesture','Запустите снаряд с таймером')
    else if(mouseOps.some(op=>op.op==='dash'))text('labGesture','Рывок')
    if(spaceOps.length){
      const dash=spaceOps.find(op=>op.op==='dash')
      const releaseOnly=spaceOps.every(op=>op.event==='release')
      text('labAction',dash?(dash.event==='release'?'Рывок при отпускании':'Рывок'):releaseOnly?'Отпустите':'Навык')
      status=releaseOnly?'Зажмите Space, прицельтесь и отпустите.':'Код применён. Нажмите Space на поле.'
    }
    refresh()
  }
  function help(show:boolean){
    el('labHelp').setAttribute('aria-expanded',String(show))
    el('labDocs').hidden=!show
    el('labEditor').hidden=show
    if(!show)editor.requestMeasure()
  }
  function setSource(source:string){
    help(false)
    editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:source},selection:{anchor:0},scrollIntoView:true})
  }
  function apply(){
    help(false)
    const source=editor.state.doc.toString()
    try{program=compile(source)}
    catch(e){
      if(!(e instanceof LabError))throw e
      compileError='Строка '+e.line+' · '+e.message
      const {from,to}=editor.state.doc.line(Math.min(e.line,editor.state.doc.lines))
      editor.dispatch({selection:{anchor:from,head:to},scrollIntoView:true})
      editor.focus()
      refresh()
      return
    }
    compileError=''
    const preset=source!==working&&samples.some(([,s])=>s===source)
    if(source!==working){previous=working;working=source}
    reset(preset?program.ops.some(op=>op.op==='field'):world.lab!.armed)
    field.focus({preventScroll:true})
  }
  select.onchange=()=>{setSource(samples[Number(select.value)][1]);select.blur()}
  el('labApply').onclick=apply
  space.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault();unlock()
    field.focus({preventScroll:true})
    space.setPointerCapture(e.pointerId)
    spacePointer=spaceQueued=true
  }
  space.onlostpointercapture=()=>{spacePointer=false}
  space.onclick=e=>{if(e.detail===0)spaceQueued=true}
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
    else if(previous){setSource(previous);apply()}
  }
  function keydown(e:KeyboardEvent){
    if((e.ctrlKey||e.metaKey)&&e.code==='Enter'){e.preventDefault();apply();return}
    if(e.code==='Escape'){
      if(completionStatus(editor.state))return
      e.preventDefault()
      if(!el('labDocs').hidden)help(false)
      else el('labExit').click()
      return
    }
    if(editor.hasFocus||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.code==='Space'&&!space.hidden&&!(e.target instanceof HTMLSelectElement||e.target instanceof HTMLButtonElement)){
      e.preventDefault()
      if(!e.repeat){unlock();spaceQueued=true;keys.add('Space')}
    }else if(['KeyW','KeyA','KeyS','KeyD'].includes(e.code)){
      e.preventDefault();keys.add(e.code)
    }
  }
  editor.contentDOM.addEventListener('focus',release)
  function pointer(e:PointerEvent){
    const rect=field.getBoundingClientRect()
    mouse.x=e.clientX-rect.left;mouse.y=e.clientY-rect.top;mouse.moved=true
    if(e.type==='pointerdown'&&e.button===0){
      e.preventDefault();unlock()
      field.focus({preventScroll:true})
      field.setPointerCapture(e.pointerId)
      down=queued=true
    }
  }
  function frame(dt:number,now:number){
    if(slow)dt/=4
    acc+=dt*HZ
    const key=(name:string)=>Number(keys.has('Key'+name))
    const lab=world.lab!
    const input={x:key('D')-key('A'),y:key('S')-key('W'),aim:aim(),fire:down,dash:spacePointer||keys.has('Space'),cursor:labCursor()}
    while(acc>=1){
      const last=lab.notice,error=lab.error
      step(world,{0:{...input,fire:queued||down,dash:spaceQueued||input.dash,cancelHeld}})
      queued=spaceQueued=cancelHeld=false
      record(world);hear(world)
      for(const effect of world.effects){
        if(effect.kind==='hit'&&effect.source===0)damage+=effect.amount??0
      }
      if(error!==lab.error||last!==lab.notice||world.effects.some(e=>!e.id&&['shot','split','block','dash'].includes(e.kind))){
        message=lab.error||lab.notice
        until=now+1700
        if(!lab.error)status=message||'Код применён'
        refresh()
      }
      if(world.effects.some(e=>e.kind==='hit'&&e.source===0||e.kind==='wall'&&!e.id)&&!world.shots.length&&!lab.error&&
        !world.effects.some(e=>e.kind==='split')&&last.startsWith('Запуск')){
        status=world.effects.some(e=>e.kind==='hit'&&e.source===0)?'Попадание · общий урон '+damage:'Снаряд попал в стену'
        refresh()
      }
      acc--
    }
    const me=world.heroes[0],energy=me.energy
    const preview=space.hidden?undefined:dashPreview(program,me.p,input)
    if(!space.hidden){
      const cooling=!!preview&&me.dashCool>0
      text('labReady',!preview?'':cooling?(Math.ceil(me.dashCool*10/HZ)/10).toFixed(1).replace('.',',')+' с':
        preview.length<1?'Стена':'⚡ '+preview.total)
      space.classList.toggle('wait',cooling)
      space.classList.toggle('empty',!!preview&&!cooling&&(preview.length<1||energy<preview.total))
      space.classList.toggle('pressed',input.dash)
    }
    text('labCharge',Math.floor(energy))
    el('labFill').style.width=energy+'%'
    text('labSpent',lab.spent)
    text('labCount',world.shots.filter(s=>!s.owner).length)
    text('labBlocked',lab.blocked)
    el('labDefense').hidden=!lab.armed&&!lab.blocked
    text('labDamage',damage)
    text('labMessage',now<until?message:'')
    draw(world,dt,world.tick/HZ,true,null,acc,preview)
  }
  reset()
  return {frame,keydown,pointer,release,keyup:(key:string)=>keys.delete(key),
    up:()=>{down=false},open:()=>{resetCamera(world.heroes[0].p);editor.requestMeasure()}}
}
