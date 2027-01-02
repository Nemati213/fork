import '@fontsource-variable/nunito'
import './style.css'
import {workshop} from './workshop.ts'
import { HZ, idle, kits, abilityName, shotCost, SKILL_COOLDOWN, payloadCost } from './abilities.ts'
import { step, create, createBattle, createDuel, summon, changeProgram, bots, ended, regen, ROUND, ranking, ZONE, REGEN, type World } from './world.ts'
import { nextRule, rules } from './rules.ts'
import { advice, easeOf, improved, LADDER_KEY, reached, readLadder, rungs, stars } from './ladder.ts'
import { actionCost, live, nextMove, type LabKey, type Program } from './lab.ts'
import { Controls, defaults, actions, assignable } from './controls.ts'
import { hear, setSound, trySound, unlock } from './audio.ts'
import { loadSettings, storeSettings, switched, turned } from './settings.ts'
import { docks, DOCK_RADIUS, distance } from './map.ts'
import { bounty, CRATE_VALUE, DEFAULT_HEROES, KILL_VALUE, REVENGE, WANTED } from './arena.ts'
import { ARRIVAL, GIANT, GIANT_PRIZE } from './giant.ts'
import { Online, hostAddress } from './online.ts'
import type { Loadout } from './room.ts'
import { Recap } from './recap.ts'
import { Replay } from './replay.ts'
import { Journal } from './journal.ts'
import { copyText } from './copy.ts'
import { resize, record, draw, aim, labCursor, colors, names, mouse, resetCamera } from './view.ts'

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const text=(id:string,v:string|number)=>{
  const node=el(id)
  if(node.textContent!==String(v))node.textContent=String(v)
}
const field=el<HTMLCanvasElement>('field'), panel=el<HTMLDialogElement>('panel')
const board=document.querySelector<HTMLElement>('.board')!
let lab:ReturnType<typeof import('./lab-ui.ts').laboratory>|undefined
let inLab=false
let current=kits[0]
const sessions:{free:World,round:World,code?:World,ladder?:World}={free:summon(create(current)),round:create(current,'round')}
let match=sessions.free,world=match
let programName='',battleSource=''
// The step of the ladder being played, and when the result of a duel is shown.
let rung=0,ending=0
const recap=new Recap(),journal=new Journal(),replay=new Replay()
let replaying=false
// The program that has just won. Its code can be opened for a few seconds after the return too.
let offer:{name:string,until:number,program?:Program}={name:'',until:0}
const note=(what:string)=>journal.note(what,performance.now()/1000)
// The kit at the moment the workshop opened, to tell a look from a change.
let untouched=''
function weaponOf(id:number){
  const player=online?.remote?.players.find(p=>online!.remote!.swap(p.id)===id)
  return player?.title??match.rivals?.[id]??match.heroes.find(h=>h.id===id)?.kit.name??''
}
// While online is set, match is the latest frame of the host's battle.
let online:Online|undefined
const botNames=[...names]
// The boss comes after the last bot. Over the network that number may belong to a hero.
const homeNames=()=>{names.splice(0,names.length,...botNames);names[DEFAULT_HEROES]=GIANT}
homeNames()
const bench=workshop(kit=>{
  current=kit
  world.heroes[0].kit=kit
  if(!online)match.heroes[0].kit=kit
})
let started=false,mode='',capture=-1,notice='',expires=0,rankingKey=''
let reward='',rewardUntil=0,answer='',answerUntil=0
let settings=loadSettings()
function applySound(){
  const {sound,volume}=settings
  setSound(sound,volume)
  el('sound').setAttribute('aria-pressed',String(sound))
  el('sound').title=sound?'Выключить звук':'Включить звук'
  el<HTMLInputElement>('volume').value=String(sound?volume:0)
  text('volumeValue',(sound?volume:0)+'%')
}
function keepSettings(next:Partial<typeof settings>){
  settings={...settings,...next}
  storeSettings(settings)
}
el('sound').onclick=()=>{
  keepSettings(switched(settings))
  applySound()
  if(settings.sound)unlock()
  el('sound').blur()
}
el('volume').oninput=()=>{keepSettings(turned(settings,Number(el<HTMLInputElement>('volume').value)));applySound()}
el('volume').onchange=()=>trySound()
applySound()
const symbols:Record<string,string>={Mouse0:'ЛКМ',ArrowUp:'↑',ArrowLeft:'←',ArrowDown:'↓',ArrowRight:'→',ShiftLeft:'Shift'}
const keyName=(key:string)=>symbols[key]??key.replace(/^Key|^Digit/,'')
const controls=new Controls()
const bindings=controls.bindings
bindings.splice(0,bindings.length,...settings.keys)
const active=()=>inLab?lab!.controls:controls
function release(){active().clear()}
function start(){
  unlock()
  if(inLab){field.focus({preventScroll:true});return}
  if(!started)journal.first('Первое нажатие',performance.now()/1000)
  started=true
}
let hintUntil=0
window.addEventListener('pointerdown',e=>{
  document.body.classList.toggle('touch',e.pointerType==='touch')
  hintUntil=e.pointerType==='touch'?performance.now()+5000:0
},true)
function point(e:PointerEvent){
  if(!inLab)return {x:e.clientX,y:e.clientY}
  const rect=field.getBoundingClientRect()
  return {x:e.clientX-rect.left,y:e.clientY-rect.top}
}
function position(e:PointerEvent){
  Object.assign(mouse,point(e),{moved:true})
  active().mouse()
  field.classList.remove('keyboard')
  document.body.classList.remove('touch')
  hintUntil=0
}
field.onpointermove=e=>{
  if(e.pointerType==='touch')active().move(e.pointerId,point(e))
  else position(e)
}
field.onpointerdown=e=>{
  if(e.button!==0||panel.open)return
  e.preventDefault()
  const c=active()
  if(e.pointerType==='touch'){
    if(!c.stick(e.pointerId,point(e),field.clientWidth,field.clientHeight,aim()))return
  }else{
    position(e)
    c.button(e.pointerId,'Mouse0')
  }
  field.setPointerCapture(e.pointerId)
  if(inLab)el('labHint').hidden=true
  start()
}
for(const [id,code] of [['shoot','ShootButton'],['dash','DashButton'],['extra','ExtraButton'],['labSpace','DashButton'],['labExtra','ExtraButton']]){
  const button=el(id)
  button.onpointerdown=e=>{
    if(e.button!==0||panel.open)return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    active().button(e.pointerId,code)
    start()
  }
}
window.onpointerup=e=>active().up(e.pointerId)
window.onlostpointercapture=e=>active().up(e.pointerId)
window.onpointercancel=release
window.onkeydown=e=>{
  document.body.classList.remove('touch')
  hintUntil=0
  if(inLab){if(!e.defaultPrevented)lab?.keydown(e);return}
  if(['saveDialog','netDialog','ladderDialog'].some(id=>el<HTMLDialogElement>(id).open))return
  if(e.metaKey||e.altKey||e.ctrlKey)return
  // Tab closes the workshop. Shift+Tab walks over its buttons, and from then on Tab does too.
  if(e.code==='Tab'&&panel.open&&(e.shiftKey||walking)){walking=true;return}
  if(e.code==='Escape'||e.code==='Tab'){
    e.preventDefault()
    if(e.repeat)return
    if(panel.open)closePanel()
    else if(e.code==='Tab'&&coded())location.hash='lab'
    else show(e.code==='Tab'?'builder':'pause')
    return
  }
  if(panel.open){
    if(capture>=0 && assignable.test(e.code)){
      e.preventDefault()
      const other=bindings.indexOf(e.code)
      if(other>=0)bindings[other]=bindings[capture]
      bindings[capture]=e.code;capture=-1;keepSettings({keys:[...bindings]});keyButtons()
    }
    return
  }
  if(e.code==='Enter'&&performance.now()<offer.until){
    e.preventDefault()
    if(!e.repeat)el('openRival').click()
    return
  }
  if(bindings.includes(e.code)){
    e.preventDefault()
    if(!e.repeat){start();controls.press(e.code)}
  }
}
window.onkeyup=e=>inLab?lab?.keyup(e.code):controls.release(e.code)
window.onblur=()=>{
  online?.rest()
  release()
  if(inLab)return
  if((started||world.range)&&!panel.open)show('pause')
}
document.onvisibilitychange=()=>{if(document.hidden){online?.rest();release()}}
const coded=()=>online?'program' in online.loadout:!!match.codes
let redraw=true
window.onresize=()=>{resize();redraw=true}
panel.oncancel=e=>{e.preventDefault();closePanel()}
el('pause').onclick=()=>show('pause')
el('edit').onclick=el('configure').onclick=()=>{
  if(coded())location.hash='lab'
  else show('builder')
}
el('close').onclick=closePanel
el('resume').onclick=async()=>{
  // After a victory the way leads up.
  if(ended(world)&&victory()&&rungs[rung+1])await climb(rung+1)
  closePanel()
}
el('defaults').onclick=()=>{bindings.splice(0,bindings.length,...defaults);capture=-1;keepSettings({keys:[...bindings]});keyButtons()}
function keyButtons(){
  el('keys').replaceChildren(...bindings.map((code,i)=>{
    const button=document.createElement('button')
    button.textContent=actions[i]
    const key=document.createElement('kbd')
    key.textContent=capture===i?'…':keyName(code)
    button.append(key)
    button.onclick=()=>{capture=capture===i?-1:i;keyButtons()}
    return button
  }))
  el('shoot').querySelector('kbd')!.textContent=keyName(bindings[4])+' / '+keyName(bindings[6])
  el('dash').querySelector('kbd')!.textContent=keyName(bindings[5])
  el('extra').querySelector('kbd')!.textContent=keyName(bindings[11])
  text('fireKey',keyName(bindings[4]))
  text('arrows',[8,7,9,10].map(i=>keyName(bindings[i])).join(' '))
  el('hint').querySelector('kbd')!.textContent=bindings.slice(0,4).map(keyName).join('')
}
let walking=false
function show(next:string){
  redraw=true;walking=false
  release();capture=-1;notice='';expires=0;mode=next
  const over=ended(world),duel=world.duel,foe=world.heroes[1]
  const editing=mode==='builder'
  panel.classList.toggle('editing',editing)
  el('builder').hidden=!editing
  el('info').hidden=editing
  text('heading',editing?'Сборка':!over?'Пауза':!duel?'Раунд окончен':victory()?'Победа':foe.kills>world.heroes[0].kills?'Поражение':'Ничья')
  text('resume',over?(!duel?'Ещё раунд':victory()&&rungs[rung+1]?'Дальше: «'+rungs[rung+1].name+'»':'Ещё раз'):world.range?'На полигон':editing?'В бой':'Продолжить')
  if(editing){
    note('Мастерская')
    untouched=JSON.stringify(current)
    bench.open(keyName(bindings[4]),keyName(bindings[5]))
  }else{
    text('journal',journal.report())
    const first=ranking(match)[0]
    const me=match.heroes[0]
    el('modes').hidden=world.range
    el('freeMode').classList.toggle('active',!online&&match===sessions.free)
    el('codeMode').classList.toggle('active',!online&&match===sessions.code)
    el('ladderMode').classList.toggle('active',!online&&match===sessions.ladder)
    el('rivalCode').hidden=!duel
    el('tipCode').hidden=!duel||!over||victory()
    el('netMode').classList.toggle('active',!!online)
    text('netMode',online?'Выйти из сети':'По сети')
    text('configure',coded()?'Изменить код':'Мастерская')
    el('menuLab').hidden=coded()
    el('roundMode').classList.toggle('active',!online&&match===sessions.round)
    el<HTMLDetailsElement>('keyPanel').open=false
    text('summary',duel?duelText(over):over?(first.id===0?'Вы победили!':'Победитель — '+names[first.id])+
      '\nВаше время в зоне — '+(me.score/HZ).toFixed(1)+' с. Уничтожено — '+me.kills+'.\n\nВ следующем раунде будет другое правило боя.':
      world.range?'Полигон. Мишень восстанавливается после уничтожения. Матч на паузе.':
      online?
      'Бой по сети не останавливается, герой стоит на месте, пока открыто меню.\n\nСборку или программу можно поменять в любой момент. После обрыва связи место хранится минуту.':
      match.codes?
      'Герой действует по программе «'+programName+'». Бой ждёт, пока вы меняете код. После кнопки «В бой» противники и очки остаются прежними.\n\nЭнергия восстанавливается так же, как у ботов. Очки как в свободном бою.':
      world.mode==='free'?
      'Свободный бой без таймера. Очки сохраняются после возрождения.\n\n+100 за соперника, +25 за контейнер, +10 в секунду за удержание круга в одиночку.\n\nТри победы без гибели, и за вашу голову дают больше. За победу над тем, кто уничтожил вас последним, +50.\n\nСтреляйте по ящикам и подбирайте аптечки. На площадках с крестом ремонт начинается через 2 секунды без урона. Кристаллы дают 25 энергии.\n\nРаз в пару минут приходит «'+GIANT+'». За него '+GIANT_PRIZE+' очков на всех, по урону.':
      'Удерживайте круг в одиночку. Побеждает тот, кто дольше контролировал зону за 90 секунд. Кристаллы дают 25 энергии.'+
      (world.rule?'\n\nПравило этого раунда — «'+rules[world.rule].name+'». '+rules[world.rule].about:'\n\nВ следующем раунде изменится одно правило боя.'))
    keyButtons()
  }
  if(!panel.open)panel.showModal()
  el(editing?'applyKit':'resume').focus({preventScroll:true})
}
// Nothing of one battle may show up in another.
function forget(){
  recap.clear();replay.clear()
  offer.until=answerUntil=0
  replaying=false
  ending=0
}
function switchTo(range:boolean){
  forget()
  if(online){
    // Practice runs locally while the hero waits in the network battle.
    world=range?create(current,'range'):match
    if(!range&&'kit' in online.loadout&&JSON.stringify(online.loadout.kit)!==JSON.stringify(current))online.equip({kit:current})
    started=true;notice='';expires=0;rewardUntil=0;rankingKey='';acc=0
    if(range)resetCamera(world.heroes[0].p)
    return
  }
  if(!range&&ended(match)){
    if(match.duel)sessions.ladder=match=again(match.codes![0].program)
    else{
      // The first round is the plain one. Every next brings a law of its own.
      const rule=nextRule(match.rule)
      sessions.round=match={...create(current,'round'),rule}
      answer='Правило раунда «'+rules[rule].name+'». '+rules[rule].about
      answerUntil=performance.now()+7000
    }
    note(match.duel?'Ещё раз':'Ещё раунд')
  }
  if(!match.codes)match.heroes[0].kit=current
  world=range?create(current,'range'):match
  started=world.tick>0
  notice='';expires=0;rewardUntil=0;rankingKey='';acc=0
  resetCamera(world.heroes[0].p)
  hud(performance.now())
}
// A program keeps the running battle, so a changed ability meets the same opponents.
function fight(program:Program,name:string){
  note('Программа «'+name+'» в бою')
  programName=name
  if(online){
    online.equip({program,title:name})
    switchTo(false)
    location.hash=''
    return
  }
  battleSource=lab!.source
  if(match.duel)match=sessions.ladder=again(program)
  else{
    if(sessions.code)changeProgram(sessions.code,program)
    else sessions.code=summon(createBattle(program,lab!.company()))
    match=sessions.code
  }
  switchTo(false)
  location.hash=''
}
const saved=(key:string)=>{try{return localStorage.getItem(key)??''}catch{return ''}}
// The same rival once more, from the beginning.
const again=(program:Program)=>createDuel(program,{name:match.rivals![1],program:match.codes![1].program},match.duel!.ease)
const victory=()=>!!world.duel&&world.heroes[0].kills>world.heroes[1].kills
// The results stay for this visit even if the browser keeps nothing.
let best=readLadder(saved(LADDER_KEY)||null)
const result=({ops,time}:{ops:number,time:number})=>population(ops,'команда','команды','команд')+' · '+Math.ceil(time/HZ)+' с'
const shine=(i:number)=>stars(rungs[i],best[rungs[i].name])
const counted=()=>'Звёзд '+rungs.flatMap((_,i)=>shine(i)).filter(([,taken])=>taken).length+' из '+rungs.length*3+'.'
// The Lab is loaded already, a duel cannot start without it.
const tip=()=>advice(rungs[rung],match.codes![0].program,name=>lab!.rival(name).program)
async function climb(i:number){
  if(online)leaveNet()
  const lab=await openLaboratory(),{name,source}=rungs[i]
  rung=i
  programName=lab.title;battleSource=lab.source
  note('Лестница «'+name+'»')
  sessions.ladder=match=createDuel(lab.program,lab.rival(name,source),easeOf(i))
  switchTo(false)
}
function settleDuel(){
  const {name}=rungs[rung],won=victory()
  if(won){
    // Another tab may have climbed something as well.
    best={...best,...readLadder(saved(LADDER_KEY)||null)}
    best[name]=improved(best[name],{ops:world.codes![0].program.ops.length,time:world.tick,...!world.heroes[1].kills&&{clean:true}})
    try{localStorage.setItem(LADDER_KEY,JSON.stringify(best))}catch{ /* private mode */ }
  }
  note('Лестница «'+name+'»: '+(won?'победа':'без победы'))
  ending=performance.now()+1100
}
function duelText(over:boolean){
  const {name,about}=rungs[rung],[me,foe]=match.heroes,score='Счёт '+me.kills+' : '+foe.kills+'.'
  if(!over)return 'Ступень '+(rung+1)+' из '+rungs.length+', соперник «'+name+'». '+about+'\n\nДуэль идёт до двух побед, на всё 90 секунд. После правки кода она начинается заново.'
  if(!victory()){
    const [sample,why]=tip()
    text('tipCode','Попробовать «'+sample+'»')
    return score+(match.tick>=ROUND?' Время вышло.':'')+'\n\nСовет: «'+sample+'». '+why
  }
  return score+' '+result({ops:match.codes![0].program.ops.length,time:match.tick})+'.\nЛучшее: '+result(best[name])+'.\n\n'+
    shine(rung).map(([what,taken])=>(taken?'★ ':'☆ ')+what).join('\n')+
    (rungs[rung+1]?'':'\n\nЛестница пройдена. '+counted())
}
el('ladderMode').onclick=async()=>{
  const {title}=await openLaboratory(),top=reached(best={...best,...readLadder(saved(LADDER_KEY)||null)}),dialog=el<HTMLDialogElement>('ladderDialog')
  text('ladderHint','Дуэли до двух побед программой из Lab, сейчас это «'+title+'». '+counted()+' Звёзды можно собирать в разных дуэлях.')
  el('rungs').replaceChildren(...rungs.map(({name,about},i)=>{
    const row=document.createElement('button'),label=document.createElement('b'),mark=document.createElement('i'),line=document.createElement('span')
    row.disabled=i>top
    row.classList.toggle('won',!!best[name])
    row.classList.toggle('next',i===top&&!best[name])
    label.textContent=(best[name]?'✓ ':i+1+'. ')+name
    const left=shine(i).filter(([,taken])=>!taken).map(([what])=>what)
    mark.textContent=best[name]?'★'.repeat(3-left.length)+'☆'.repeat(left.length)+' '+result(best[name]):''
    line.textContent=i>top?'Откроется после победы над предыдущим.':!best[name]?about:left.length?'Осталось: '+left.join(', ')+'.':'Все звёзды собраны.'
    row.append(label,mark,line)
    row.onclick=async()=>{dialog.close();await climb(i);closePanel()}
    return row
  }))
  dialog.showModal()
  el('rungs').children[top].scrollIntoView({block:'nearest'})
}
el('ladderBack').onclick=()=>el<HTMLDialogElement>('ladderDialog').close()
async function study(name:string,source?:string){
  const lab=await openLaboratory()
  location.hash='lab'
  await route()
  lab.openSample(name,battleSource,source)
}
el('rivalCode').onclick=()=>study(rungs[rung].name,rungs[rung].source)
el('tipCode').onclick=()=>{
  const [sample]=tip()
  note('Совет «'+sample+'»')
  return study(sample)
}
// Forget the game first, closing it reports back to the page.
function hangUp(){
  const game=online
  online=undefined
  game?.close()
}
function leaveNet(){
  hangUp()
  homeNames()
  rankingKey=''
  el('netStatus').hidden=true
  match=sessions.free
  switchTo(false)
}
el('copyJournal').onclick=async()=>{
  const done=await copyText(journal.report(),el('journalPanel'))
  text('copyJournal',done?'Скопировано':'Браузер не разрешил копирование')
  setTimeout(()=>text('copyJournal','Скопировать'),2500)
}
// A page from the host of somebody else was opened to play with him.
const guest=import.meta.env.PROD&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)
el('netMode').onclick=async()=>{
  if(online){leaveNet();show('pause');return}
  const input=el<HTMLInputElement>
  // The host serves the game itself, the dev server lives on another port.
  // The built page comes from the host itself, whatever its port is.
  input('netHost').value=!guest&&saved('fork:host')||(import.meta.env.DEV?location.hostname+':8790':location.host)
  input('netName').value=saved('fork:name')
  input('netOpen').checked=saved('fork:open')!=='no'
  text('netHint','')
  const {program,title}=await openLaboratory()
  const list=el<HTMLSelectElement>('netLoadout')
  list.replaceChildren(new Option('Сборка «'+current.name+'»','kit'),new Option('Программа «'+title+'»','program'))
  list.value=match.codes?'program':'kit'
  el('netForm').onsubmit=e=>{
    e.preventDefault()
    const host=hostAddress(input('netHost').value),name=input('netName').value.trim()
    if(!host){text('netHint','Проверьте адрес. Пример: 192.168.0.5:8790');return}
    try{localStorage.setItem('fork:host',host);localStorage.setItem('fork:name',name);localStorage.setItem('fork:open',input('netOpen').checked?'yes':'no')}catch{ /* private mode */ }
    if(list.value==='program')programName=title
    joinNet(host,name,list.value==='program'?{program,title}:{kit:current},input('netOpen').checked)
  }
  el<HTMLDialogElement>('netDialog').showModal()
}
el('netCancel').onclick=()=>{
  if(online&&!online.remote){online.close();online=undefined}
  el<HTMLDialogElement>('netDialog').close()
}
el('netDialog').addEventListener('cancel',()=>{if(online&&!online.remote){online.close();online=undefined}})
let lostNet=''
function explainLoss(){
  show('pause')
  text('summary',lostNet)
  lostNet=''
}
function joinNet(host:string,name:string,loadout:Loadout,open:boolean){
  hangUp()
  const game:Online=online=new Online(host,name,loadout,open,()=>{
    if(online!==game)return
    const dialog=el<HTMLDialogElement>('netDialog')
    if(game.status==='closed'&&!game.remote){
      text('netHint',game.message);online=undefined
      return
    }
    if(!game.remote){text('netHint',game.message);return}
    if(game.refused){
      notice='Хост не принял программу. '+game.refused;expires=performance.now()+5000
      game.refused=''
    }
    if(game.status==='closed'){
      const reason=game.message
      leaveNet()
      lostNet=reason.replace(/[^.]$/,'$&.')+' Вы вернулись в бой с ботами.'
      // The menu lives in the arena. In the Lab it would be an invisible modal.
      if(!inLab)explainLoss()
      return
    }
    for(const p of game.remote.players)names[game.remote.swap(p.id)]=p.giant?GIANT:p.human?p.name:botNames[game.remote.swap(p.id)]
    names[0]='Вы'
    rankingKey=''
    if(dialog.open){forget();dialog.close();if(panel.open)panel.close();started=true;acc=0}
  })
}
el('codeMode').onclick=async()=>{
  if(online)leaveNet()
  if(sessions.code){match=sessions.code;switchTo(false);show('pause');return}
  const lab=await openLaboratory()
  match=sessions.free
  fight(lab.program,lab.title)
  closePanel()
}
for(const name of ['free','round'] as const){
  el(name+'Mode').onclick=()=>{
    if(online)leaveNet()
    match=sessions[name]
    switchTo(false)
    show('pause')
  }
}
function closePanel(){
  if(mode==='builder'){
    bench.close()
    if(JSON.stringify(current)!==untouched)note('Сборка изменена')
  }
  if(online&&!world.range)switchTo(false)
  if(ended(world))switchTo(false)
  panel.close();capture=-1;release()
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
  last=performance.now()
}
el('applyKit').onclick=()=>{if(world.range)switchTo(false);closePanel()}
el('try').onclick=()=>{switchTo(true);closePanel()}
el('back').onclick=()=>{switchTo(false);closePanel()}

const plural=new Intl.PluralRules('ru')
function population(n:number,one:string,few:string,many:string){
  const form=plural.select(n)
  return n+' '+(form==='one'?one:form==='few'?few:many)
}

function hud(now:number){
  const me=world.heroes[0],code=world.codes?.[0]
  const free=world.mode==='free'
  const sec=Math.ceil((ROUND-world.tick)/HZ)
  if(world.mode==='round')text('timer',Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'))
  el('timer').hidden=world.mode!=='round'
  el('kills').hidden=!free
  text('fragCount',me.kills)
  const players=online?.remote?.players,people=players?.filter(p=>p.human).length??1
  const robots=(players??world.heroes).filter(h=>!h.giant).length-people
  text('population',population(people,'игрок','игрока','игроков')+' · '+population(robots,'бот','бота','ботов'))
  if(online){
    const bad=online.status!=='playing'||online.late
    el('netStatus').hidden=false
    el('netStatus').classList.toggle('bad',bad)
    text('netStatus',online.status!=='playing'?online.message:online.late?'Хост молчит, ждём…':'По сети · '+Math.round(online.ping)+' мс')
  }
  el('district').hidden=!free
  const dock=docks.find(p=>distance(p,me.p)<650)
  if(free)text('district',dock?.name??(Math.abs(me.p.x)<820&&Math.abs(me.p.y)<660?'Центр':Math.abs(me.p.x)>Math.abs(me.p.y)?(me.p.x>0?'Восток':'Запад'):(me.p.y>0?'Юг':'Север')))
  const repairing=free&&dock&&distance(me.p,dock)<=DOCK_RADIUS&&me.hp<100&&!me.dead
  // A phone has no Enter, there the line itself is the button.
  const boss=world.heroes.find(h=>h.giant),coming=boss&&boss.dead&&boss.dead<=ARRIVAL?
    GIANT+' придёт через '+Math.ceil(boss.dead/HZ)+' с · '+GIANT_PRIZE+' очков на всех, кто его ранит':''
  const touching=document.body.classList.contains('touch'),invite=(touching?'Открыть код «':'Enter — открыть код «')+offer.name+'»'
  text('reward',replaying?'▶ Повтор':now<rewardUntil?reward:now<answerUntil?answer:coming?coming:repairing?(me.hurt?'Ремонт через '+Math.ceil(me.hurt/HZ)+' с':'Идёт ремонт'):
    now<offer.until&&!me.dead?invite:'')
  el('reward').classList.toggle('offer',el('reward').textContent===invite)
  el('back').hidden=!world.range
  board.hidden=world.range
  const contested=world.control===-2&&distance(world.zone,me.p)<=ZONE&&!me.dead
  text('mode',world.range?'Полигон':world.duel?'Ступень '+(rung+1)+(innerWidth<=480?'':' · '+rungs[rung].name):world.control===0?(free?'Зона +10/с':'Зона ваша'):contested?'Идёт спор':online?'Бой по сети':code?'Бой с кодом':free?'Свободный бой':world.rule?(innerWidth<=480?'':'Зона · ')+rules[world.rule].name:'Захват зоны')
  text('kit',code?(online&&'title' in online.loadout?online.loadout.title:programName):online&&'kit' in online.loadout?online.loadout.kit.name:me.kit.name)
  el('edit').title=code?'Изменить код в Lab (Tab)':'Мастерская (Tab)'
  const pressed=(key:LabKey)=>code?code.program.ops.filter(op=>op.key===key&&op.event!=='tick'&&op.event!=='hit'):[]
  const does=(key:LabKey,...kinds:string[])=>pressed(key).some(op=>kinds.includes(op.op))
  const called=(key:LabKey,other:string)=>does(key,'dash')?'Рывок':does(key,'jump')?'Прыжок':does(key,'field')?'Щит':other
  for(const [id,name] of [['dash',code?called('Space','Навык'):abilityName(me.kit)],['extra',called('E','Навык 2')]]){
    if(el(id+'Name').textContent===name)continue
    text(id+'Name',name)
    el(id).setAttribute('aria-label',name)
  }
  text('health',me.hp);text('charge',Math.floor(me.energy))
  el('hp').style.width=me.hp+'%';el('energy').style.width=me.energy+'%'
  const flying=code&&live(world.shots,0)
  const gun=code?actionCost(code.program,'LMB',flying):shotCost(me.kit),skill=code?actionCost(code.program,'Space',flying):payloadCost(me.kit),third=code?actionCost(code.program,'E',flying):0
  el('shoot').parentElement!.hidden=!!code&&!pressed('LMB').length
  el('dash').parentElement!.hidden=!!code&&!pressed('Space').length
  // Only programs have a third button.
  el('extra').parentElement!.hidden=!pressed('E').length
  text('shootName',code?'Программа':'Залп')
  // How much of a button is still dark: the cooldown of a dash and a jump, or the missing energy.
  const missing=(cost:number)=>Math.max(0,cost-me.energy)/regen(world)/Math.max(1,cost/REGEN)
  const waits=(key:LabKey,cost:number)=>!code||does(key,'dash','jump')?me.dashCool/SKILL_COOLDOWN:missing(cost)
  for(const [id,f] of [['shoot',code?missing(gun):Math.max(me.cool,(gun-me.energy)/regen(world))/me.kit.cooldown],
    ['dash',waits('Space',skill)],['extra',waits('E',third)]] as const){
    el(id).querySelector('i')!.style.clipPath='inset('+Math.max(0,100-100*f)+'% 0 0)'
  }
  el('shoot').classList.toggle('empty',me.energy<gun)
  el('shoot').classList.toggle('pressed',code?code.down:me.cool>me.kit.cooldown-6)
  el('dash').classList.toggle('pressed',code?code.spaceDown:me.dashCool>SKILL_COOLDOWN-6)
  el('dash').classList.toggle('empty',me.energy<skill)
  el('extra').classList.toggle('pressed',!!code?.extraDown)
  el('extra').classList.toggle('empty',me.energy<third)
  el('hint').hidden=started||world.range
  el('touchHint').hidden=now>=hintUntil||!!me.dead||now<expires
  text('hintTab',code?'Изменить код':'Мастерская')
  // Over the network only an author who agreed to show his program sends it along.
  const remote=online?.remote,lesson=remote?.lesson&&remote.swap(remote.lesson.id)===me.killer?remote.lesson:undefined
  const rival=me.dead&&(online?lesson?.title:world.beaten)
  if(rival)offer={name:rival,until:now+5000,program:lesson?.program}
  const message=me.dead?names[me.killer]+' уничтожил вас'+(rival?' · «'+rival+'»':'')+
    ' · Возрождение через '+Math.ceil(me.dead/HZ)+' с'+(code&&!touching?' · Tab — изменить код':'')+
    (recap.text?'\n'+recap.text:''):now<expires?notice:''
  el('feedback').hidden=!message
  text('message',message)
  el('openRival').hidden=!rival
  if(rival)text('rivalLabel','Открыть код «'+rival+'»')
  if(world.range)return
  const order=ranking(world)
  const visible=order.slice(0,innerWidth<=765||innerHeight<=570?3:5)
  if(!visible.includes(me))visible[visible.length-1]=me
  const points=({score,kills}:typeof me)=>world.duel?String(kills):free?String(score):Math.floor(score/HZ)+' с'
  const key=visible.map(h=>h.id+'-'+points(h)).join()+'-'+order.indexOf(me)
  if(key===rankingKey)return
  rankingKey=key
  el('rows').replaceChildren(...visible.map(h=>{
    const row=document.createElement('div')
    row.className='row'+(h.id?'':' me')
    const pos=document.createElement('em'),dot=document.createElement('i'),value=document.createElement('b')
    pos.textContent=String(order.indexOf(h)+1);dot.style.background=colors[h.id];value.textContent=points(h)
    const name=document.createElement('span')
    name.textContent=names[h.id]
    row.append(pos,dot,name,value)
    return row
  }))
}
let last=performance.now(),acc=0,clock=1
el('menuLab').onclick=el('openLab').onclick=()=>{location.hash='lab'}
el('openRival').onclick=()=>{
  if(performance.now()>=offer.until||!lab||inLab||panel.open)return
  offer.until=0
  location.hash='lab'
  void route()
  if(offer.program)lab.openProgram(offer.name,offer.program)
  else lab.openSample(offer.name,battleSource,(world.pool??rungs).find(r=>r.name===offer.name)?.source)
}
el('reward').onclick=()=>el('openRival').click()
// The same weapon as a program, a first step from sliders to code.
el('asCode').onclick=async()=>{
  const lab=await openLaboratory()
  note('Сборка «'+current.name+'» как код')
  location.hash='lab'
  await route()
  lab.openKit(current)
}
el('labExit').onclick=()=>{location.hash=''}
async function openLaboratory(){
  if(!lab){
    const [{laboratory},compiler]=await Promise.all([import('./lab-ui.ts'),import('./lab-compiler.ts')])
    lab??=laboratory(field,compiler,fight,note)
  }
  return lab
}
async function route(){
  const open=location.hash==='#lab'
  if(open===inLab)return
  if(open&&!lab){
    await openLaboratory()
    if(location.hash!=='#lab'||inLab)return
  }
  if(panel.open){if(mode==='builder')bench.close();panel.close()}
  el<HTMLDialogElement>('saveDialog').close()
  controls.clear();lab?.controls.clear()
  inLab=open
  if(open)note('Lab')
  document.title=open?'FORK Lab · JavaScript':'FORK · Арена'
  el('arenaHud').hidden=open
  el('lab').hidden=!open
  if(open){
    el('labPlay').prepend(field)
    field.tabIndex=-1
  }else{
    document.body.prepend(field)
    field.removeAttribute('tabindex')
    resetCamera(world.heroes[0].p)
    if(lostNet)explainLoss()
    else if(ended(world))show('end')
  }
  field.classList.remove('keyboard')
  mouse.moved=false
  resize()
  if(open)lab!.open()
  last=performance.now()
}
window.onhashchange=route
void route()
function rewards(now:number){
  if(!world.range){
    recap.feed(world,id=>names[id],weaponOf)
    // The frame time may be older than the press that caused this step.
    journal.feed(world,performance.now()/1000)
  }
  if(world.answered?.tick===world.tick){
    answer=names[world.answered.id]+' взял «'+world.answered.name+'» против вас'
    answerUntil=now+4000
  }
  if(world.duel&&world.effects.some(e=>e.kind==='burst')){
    reward='Счёт '+world.heroes[0].kills+' : '+world.heroes[1].kills;rewardUntil=now+1600
  }
  if(world.mode==='free')for(const e of world.effects){
    if(e.kind==='burst'&&e.parts){
      const mine=e.parts.find(([id])=>id===0)?.[1]
      reward=mine?GIANT+' повержен  +'+mine+' из '+GIANT_PRIZE:GIANT+' повержен без вас'
      rewardUntil=now+3200
    }else if(e.kind==='burst'&&e.source===0){
      const points=e.points??KILL_VALUE,{streak=0}=world.heroes[0]
      reward='Уничтожен '+names[e.id]+'  +'+points+(e.revenge?' · реванш':'')+(points>KILL_VALUE+(e.revenge?REVENGE:0)?' · награда за голову':'')
      rewardUntil=now+(points>KILL_VALUE?2200:1250)
      if(streak>=WANTED){answer='Побед подряд: '+streak+'. За вашу голову дают +'+bounty(streak);answerUntil=rewardUntil+2500}
    }else if(e.kind==='open'&&e.id===0){
      reward='Контейнер  +'+CRATE_VALUE;rewardUntil=now+850
    }
  }
}
// The network battle goes on behind menus, the Lab and the practice range.
let netAcc=0
function runOnline(game:Online,dt:number,now:number){
  const busy=panel.open||inLab||world.range
  netAcc+=dt*HZ
  while(netAcc>=1){
    netAcc--
    const me=match.heroes[0]
    // Prediction can advance several steps between two rendered frames.
    const origin=controls.touch.aim!==null?game.remote!.mini.heroes[0].p:me.p
    game.tick(busy?{...idle,aim:me.aim,cancelHeld:true}:controls.sample(aim(),me.cool,!!me.dead,origin,labCursor()))
  }
  game.flush()
  const view=game.frame(dt)
  if(!view)return
  const before=match.codes?.[0]?.error
  match=view
  if(world.range)return
  world=view
  if(busy)return
  if(!replaying)record(world)
  replay.feed(world);hear(world);rewards(now)
  const error=world.heroes[0].error||world.codes?.[0]?.error
  if(error&&(error!==before||world.heroes[0].error)){notice=error;expires=now+1100}
}
function frame(now:number){
  const passed=Math.max(0,(now-last)/1000),dt=Math.min(.15,passed)
  last=now
  requestAnimationFrame(frame)
  journal.spend(inLab?'Lab':panel.open?(mode==='builder'?'мастерская':'меню'):world.range?'полигон':started?'бой':'до первого нажатия',Math.min(2,passed))
  if(online?.remote)runOnline(online,dt,now)
  if(inLab){lab!.frame(dt,now);return}
  if(panel.open&&mode==='builder')bench.tick(now)
  if(panel.open&&!redraw&&!online)return
  redraw=false
  if(!panel.open){
    clock+=dt
    const me=world.heroes[0]
    if(online&&!world.range)acc=netAcc
    else if(started||world.range){
      acc+=dt*HZ
      while(acc>=1){
        if(ended(world)){acc=0;break}
        const code=world.codes?.[0],before=code?.error
        const input=controls.sample(aim(),me.cool,!!me.dead,code?me.p:undefined,code?labCursor():undefined)
        step(world,{0:input,...bots(world)})
        if(code?.error&&(code.error!==before||world.tick%30===0)){notice=code.error;expires=now+1600}
        if(!replaying)record(world)
        if(!world.range)replay.feed(world)
        hear(world);rewards(now)
        if(me.error){notice=me.error;expires=now+650}
        else if(world.effects.some(e=>e.id===0&&e.kind==='shot'))expires=0
        acc--
        if(ended(world)){
          if(world.duel)settleDuel()
          else{note('Раунд доигран');show('end')}
          acc=0;break
        }
      }
      // Let the last blow be seen.
      if(ending&&performance.now()>=ending){ending=0;show('end')}
    }else me.aim=aim()
  }
  field.classList.toggle('keyboard',controls.keyboardAim!==null)
  const preview=world.codes&&nextMove(world.codes[0],world.heroes[0].p,
    {...idle,...controls.direction(),aim:controls.keyboardAim??controls.touch.aim??aim()},world.shots)
  const past=panel.open||world.range?undefined:replay.show(world,acc)
  if(past){
    if(past.start)resetCamera(past.world.heroes[0].p)
    past.fresh.forEach(record)
    draw(past.world,dt,clock,false,null,past.fraction,undefined,controls.touch)
  }else{
    // Sparks of the past have no place in the present.
    if(replaying&&!world.heroes[0].dead)resetCamera(world.heroes[0].p)
    draw(world,panel.open?0:dt,clock,!panel.open,controls.keyboardAim,acc,preview,controls.touch)
  }
  replaying=!!past
  hud(now)
}
resize()
// The hints on the screen name the player's own keys from the first frame.
keyButtons()
requestAnimationFrame(frame)
if(guest&&!location.hash)el('netMode').click()
