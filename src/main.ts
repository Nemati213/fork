import '@fontsource-variable/nunito'
import './style.css'
import {workshop} from './workshop.ts'
import { HZ, kits, abilityName, shotCost, SKILL_COOLDOWN, payloadCost } from './abilities.ts'
import { step, create, bots, ROUND, ranking, ZONE, REGEN } from './world.ts'
import { Controls, defaults, actions } from './controls.ts'
import { hear, toggleSound, unlock } from './audio.ts'
import { docks, DOCK_RADIUS, distance } from './map.ts'
import { CRATE_VALUE, KILL_VALUE } from './arena.ts'
import { resize, record, draw, aim, colors, names, mouse, resetCamera } from './view.ts'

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
const sessions={free:create(current),round:create(current,'round')}
let match=sessions.free,world=match
const bench=workshop(kit=>{
  current=kit
  world.heroes[0].kit=match.heroes[0].kit=kit
})
let started=false,mode='',capture=-1,notice='',expires=0,rankingKey=''
let reward='',rewardUntil=0
el('sound').onclick=()=>{
  const on=toggleSound()
  el('sound').setAttribute('aria-pressed',String(on))
  el('sound').title=on?'Выключить звук':'Включить звук'
  el('sound').blur()
}
const symbols:Record<string,string>={Mouse0:'ЛКМ',ArrowUp:'↑',ArrowLeft:'←',ArrowDown:'↓',ArrowRight:'→',ShiftLeft:'Shift'}
const keyName=(key:string)=>symbols[key]??key.replace(/^Key|^Digit/,'')
const controls=new Controls()
const bindings=controls.bindings
function release(){controls.clear()}
function press(code:string){
  if(panel.open)return
  unlock()
  started=true
  controls.press(code)
}
function position(e:PointerEvent){
  if(inLab){lab?.pointer(e);return}
  if(e.pointerType==='touch'&&e.target!==field)return
  mouse.x=e.clientX;mouse.y=e.clientY;mouse.moved=true
  controls.keyboardAim=null
  field.classList.remove('keyboard')
}
field.onpointermove=position
field.onpointerdown=e=>{
  if(inLab){lab?.pointer(e);return}
  if(e.button===0){
    e.preventDefault()
    field.setPointerCapture(e.pointerId)
    position(e);press('Mouse0')
  }
}
function releaseMouse(){if(inLab)lab?.up();else controls.release('Mouse0')}
field.onlostpointercapture=releaseMouse
for(const [id,code] of [['shoot','ShootButton'],['dash','DashButton']]){
  const button=el(id)
  button.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    press(code)
  }
  button.onlostpointercapture=()=>controls.release(code)
}
window.onpointerup=e=>{if(e.button===0)releaseMouse()}
window.onpointercancel=releaseMouse
window.onkeydown=e=>{
  if(inLab){if(!e.defaultPrevented)lab?.keydown(e);return}
  if(el<HTMLDialogElement>('saveDialog').open)return
  if(e.metaKey||e.altKey||e.ctrlKey)return
  if(e.code==='Escape'||e.code==='Tab'){
    e.preventDefault()
    if(e.repeat)return
    if(panel.open)closePanel()
    else show(e.code==='Tab'?'builder':'pause')
    return
  }
  if(panel.open){
    if(capture>=0 && /^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|Arrow(Up|Down|Right|Left))$/.test(e.code)){
      e.preventDefault()
      const other=bindings.indexOf(e.code)
      if(other>=0)bindings[other]=bindings[capture]
      bindings[capture]=e.code;capture=-1;keyButtons()
    }
    return
  }
  if(bindings.includes(e.code)){
    e.preventDefault()
    if(!e.repeat)press(e.code)
  }
}
window.onkeyup=e=>inLab?lab?.keyup(e.code):controls.release(e.code)
window.onblur=()=>{
  if(inLab){lab?.release();return}
  release()
  if((started||world.range)&&!panel.open)show('pause')
}
let redraw=true
window.onresize=()=>{resize();redraw=true}
panel.oncancel=e=>{e.preventDefault();closePanel()}
el('pause').onclick=()=>show('pause')
el('edit').onclick=el('configure').onclick=()=>show('builder')
el('close').onclick=el('resume').onclick=closePanel
el('defaults').onclick=()=>{bindings.splice(0,bindings.length,...defaults);capture=-1;keyButtons()}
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
  text('arrows',[8,7,9,10].map(i=>keyName(bindings[i])).join(' '))
  el('hint').querySelector('kbd')!.textContent=bindings.slice(0,4).map(keyName).join('')
}
function show(next:string){
  redraw=true
  release();capture=-1;notice='';expires=0;mode=next
  const over=world.mode==='round'&&world.tick>=ROUND
  const editing=mode==='builder'
  panel.classList.toggle('editing',editing)
  el('builder').hidden=!editing
  el('info').hidden=editing
  text('heading',editing?'Сборка':over?'Раунд окончен':'Пауза')
  text('resume',over?'Ещё раунд':world.range?'На полигон':editing?'В бой':'Продолжить')
  if(editing)bench.open(keyName(bindings[4]),keyName(bindings[5]))
  else{
    const first=ranking(match)[0]
    const me=match.heroes[0]
    el('modes').hidden=world.range
    el('freeMode').classList.toggle('active',world.mode==='free')
    el('roundMode').classList.toggle('active',world.mode==='round')
    el<HTMLDetailsElement>('keyPanel').open=false
    text('summary',over?(first.id===0?'Вы победили!':'Победитель — '+names[first.id])+
      '\nВаше время в зоне — '+(me.score/HZ).toFixed(1)+' с. Уничтожено — '+me.kills+'.':
      world.range?'Полигон. Мишень восстанавливается после уничтожения. Матч на паузе.':
      world.mode==='free'?
      'Свободный бой без таймера. Очки сохраняются после возрождения.\n\n+100 за соперника, +25 за контейнер, +10 в секунду за удержание круга в одиночку.\n\nСтреляйте по ящикам и подбирайте аптечки. На площадках с крестом ремонт начинается через 2 секунды без урона. Кристаллы дают 25 энергии.':
      'Удерживайте круг в одиночку. Побеждает тот, кто дольше контролировал зону за 90 секунд. Кристаллы дают 25 энергии.')
    keyButtons()
  }
  if(!panel.open)panel.showModal()
  el(editing?'applyKit':'resume').focus({preventScroll:true})
}
function switchTo(range:boolean){
  if(!range&&match.mode==='round'&&match.tick>=ROUND){
    sessions.round=match=create(current,'round')
  }
  match.heroes[0].kit=current
  world=range?create(current,'range'):match
  started=world.tick>0
  notice='';expires=0;rewardUntil=0;rankingKey='';acc=0
  resetCamera(world.heroes[0].p)
  hud(performance.now())
}
for(const name of ['free','round'] as const){
  el(name+'Mode').onclick=()=>{
    match=sessions[name]
    switchTo(false)
    show('pause')
  }
}
function closePanel(){
  if(mode==='builder')bench.close()
  if(world.mode==='round'&&world.tick>=ROUND)switchTo(false)
  panel.close();capture=-1;release()
  if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
  last=performance.now()
}
el('applyKit').onclick=()=>{if(world.range)switchTo(false);closePanel()}
el('try').onclick=()=>{switchTo(true);closePanel()}
el('back').onclick=()=>{switchTo(false);closePanel()}

function hud(now:number){
  const me=world.heroes[0]
  const free=world.mode==='free'
  const sec=Math.ceil((ROUND-world.tick)/HZ)
  if(world.mode==='round')text('timer',Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'))
  el('timer').hidden=world.mode!=='round'
  el('kills').hidden=!free
  text('fragCount',me.kills)
  text('population',free?'1 игрок · 12 ботов':'1 игрок · 3 бота')
  el('district').hidden=!free
  const dock=docks.find(p=>distance(p,me.p)<650)
  if(free)text('district',dock?.name??(Math.abs(me.p.x)<820&&Math.abs(me.p.y)<660?'Центр':Math.abs(me.p.x)>Math.abs(me.p.y)?(me.p.x>0?'Восток':'Запад'):(me.p.y>0?'Юг':'Север')))
  const repairing=free&&dock&&distance(me.p,dock)<=DOCK_RADIUS&&me.hp<100&&!me.dead
  text('reward',now<rewardUntil?reward:repairing?(me.hurt?'Ремонт через '+Math.ceil(me.hurt/HZ)+' с':'Идёт ремонт'):'')
  el('back').hidden=!world.range
  board.hidden=world.range
  const contested=world.control===-2&&distance(world.zone,me.p)<=ZONE&&!me.dead
  text('mode',world.range?'Полигон':world.control===0?(free?'Зона +10/с':'Зона ваша'):contested?'Идёт спор':free?'Свободный бой':'Захват зоны')
  text('kit',me.kit.name)
  const skillName=abilityName(me.kit)
  if(el('dashName').textContent!==skillName){
    text('dashName',skillName)
    el('dash').setAttribute('aria-label',skillName)
  }
  text('health',me.hp);text('charge',Math.floor(me.energy))
  el('hp').style.width=me.hp+'%';el('energy').style.width=me.energy+'%'
  const recharge=(shotCost(me.kit)-me.energy)/(world.range?1:REGEN)
  for(const [id,f] of [['shoot',Math.max(me.cool,recharge)/me.kit.cooldown],['dash',me.dashCool/SKILL_COOLDOWN]] as const){
    el(id).querySelector('i')!.style.clipPath='inset('+Math.max(0,100-100*f)+'% 0 0)'
  }
  el('shoot').classList.toggle('empty',me.energy<shotCost(me.kit))
  el('shoot').classList.toggle('pressed',me.cool>me.kit.cooldown-6)
  el('dash').classList.toggle('pressed',me.dashCool>SKILL_COOLDOWN-6)
  el('dash').classList.toggle('empty',me.energy<payloadCost(me.kit))
  el('hint').hidden=started||world.range
  text('feedback',me.dead?names[me.killer]+' уничтожил вас · Возрождение через '+Math.ceil(me.dead/HZ)+' с':now<expires?notice:'')
  if(world.range)return
  const order=ranking(world)
  const visible=order.slice(0,innerWidth<=765||innerHeight<=570?3:5)
  if(!visible.includes(me))visible[visible.length-1]=me
  const points=(score:number)=>free?String(score):Math.floor(score/HZ)+' с'
  const key=visible.map(h=>h.id+'-'+points(h.score)).join()+'-'+order.indexOf(me)
  if(key===rankingKey)return
  rankingKey=key
  el('rows').replaceChildren(...visible.map(h=>{
    const row=document.createElement('div')
    row.className='row'+(h.id?'':' me')
    const pos=document.createElement('em'),dot=document.createElement('i'),value=document.createElement('b')
    pos.textContent=String(order.indexOf(h)+1);dot.style.background=colors[h.id];value.textContent=points(h.score)
    row.append(pos,dot,names[h.id],value)
    return row
  }))
}
let last=performance.now(),acc=0,clock=1
el('menuLab').onclick=el('openLab').onclick=()=>{location.hash='lab'}
el('labExit').onclick=()=>{location.hash=''}
async function route(){
  const open=location.hash==='#lab'
  if(open===inLab)return
  if(open&&!lab){
    const [{laboratory},compiler]=await Promise.all([import('./lab-ui.ts'),import('./lab-compiler.ts')])
    if(location.hash!=='#lab'||inLab)return
    lab=laboratory(field,compiler)
  }
  if(panel.open){if(mode==='builder')bench.close();panel.close()}
  el<HTMLDialogElement>('saveDialog').close()
  release();lab?.release()
  inLab=open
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
    if(world.mode==='round'&&world.tick>=ROUND)show('end')
  }
  field.classList.remove('keyboard')
  mouse.moved=false
  resize()
  if(open)lab!.open()
  last=performance.now()
}
window.onhashchange=route
void route()
function frame(now:number){
  const dt=Math.max(0,Math.min(.15,(now-last)/1000))
  last=now
  requestAnimationFrame(frame)
  if(inLab){lab!.frame(dt,now);return}
  if(panel.open&&mode==='builder')bench.tick(now)
  if(panel.open&&!redraw)return
  redraw=false
  if(!panel.open){
    clock+=dt
    const me=world.heroes[0]
    if(started||world.range){
      acc+=dt*HZ
      while(acc>=1){
        const input=controls.sample(aim(),me.cool,!!me.dead)
        step(world,{0:input,...bots(world)})
        record(world);hear(world)
        if(world.mode==='free')for(const e of world.effects){
          if(e.kind==='burst'&&e.source===0){
            reward='Уничтожен '+names[e.id]+'  +'+KILL_VALUE;rewardUntil=now+1250
          }else if(e.kind==='open'&&e.id===0){
            reward='Контейнер  +'+CRATE_VALUE;rewardUntil=now+850
          }
        }
        if(me.error){notice=me.error;expires=now+650}
        else if(world.effects.some(e=>e.id===0&&e.kind==='shot'))expires=0
        acc--
        if(world.mode==='round'&&world.tick===ROUND){show('end');acc=0;break}
      }
    }else me.aim=aim()
  }
  field.classList.toggle('keyboard',controls.keyboardAim!==null)
  draw(world,panel.open?0:dt,clock,!panel.open,controls.keyboardAim,acc)
  hud(now)
}
resize()
requestAnimationFrame(frame)
