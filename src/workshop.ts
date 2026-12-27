import {examples,abilityCost,issue,comboWarning,shotCount,shotCost,bearing,validKit,type Kit,
  HZ,BLAST,SKILL_COOLDOWN,SPLIT_AT} from './abilities.ts'
import {load,persist,LIMIT} from './library.ts'
import {demonstration} from './preview.ts'
import './workshop.css'

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const paths:Record<string,string>={
  save:'M4 3h13l4 4v14H3V3h1M8 3v6h8V3M7 21v-8h10v8',
  reset:'M4 10a8.3 8.3 0 1 1 1 7M4 4v6h6',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
  play:'M6 4v16l14-8z',
  code:'M8 5 2 12l6 7M16 5l6 7-6 7',
  fan:'M12 20V3m-3 3 3-3 3 3M9 19 2 9m0 4V9h4m9 10 7-10m-4 0h4v4',
  row:'M4 19V5M1 8l3-3 3 3m5 11V5M9 8l3-3 3 3m5 11V5m-3 3 3-3 3 3',
  ring:'M12 2v5m0 10v5M2 12h5m10 0h5M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3M12 10a2 2 0 1 1-.01 0',
  manual:'M4 20 17 7m-6 13 9-5M4 13l5-9m6 1 2-2 4 4-2 2zM3 18h3v3H3z',
  bounce:'M3 20 10 5l8 13m-5-2 5 2 1-5M3 2h18',
  split:'M12 21v-8L4 5m0 6V5h6m2 8 8-8m-6 0h6v6',
  blast:'M11 2l3 6 7-4-3 7 5 4-7 1-1 7-5-5-6 3 2-7-5-3 7-2z',
  dash:'M4 6l6 6-6 6M13 6l6 6-6 6',
  target:'M12 4a8 8 0 1 1-.01 0M12 9a3 3 0 1 1-.01 0M12 2v4m0 12v4M2 12h4m12 0h4',
  aim:'M3 21 9 2l5 8 8 5-19 6z',
  back:'M20 6h-8a6 6 0 0 0 0 12h7M5 12l-4-4m4 4 5-3',
  stay:'M4 4h16v16H4zM10 10h4v4h-4z',
  off:'M12 3a9 9 0 1 1-.01 0M6 6l12 12',
  copy:'M3 3h12v12H3zM10 19v2h11V10h-2',
  orbit:'M12 9a3 3 0 1 1-.01 0M5 7a9 9 0 0 1 16 6M19 17a9 9 0 0 1-16-6M5 5a2 2 0 1 1-.01 0M19 15a2 2 0 1 1-.01 0',
  move:'M12 2v20M2 12h20M9 5l3-3 3 3m0 14-3 3-3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
  pulse:'M2 12h5l3-8 4 16 3-8h5',
}
function icon(name:string){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'path')
  path.setAttribute('d',paths[name])
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  svg.append(path)
  return svg
}
const effects={
  bounce:'Два отскока от стен (+6).',
  split:'Через '+(SPLIT_AT/HZ).toFixed(2).replace('.',',')+' с два осколка делят урон (+6).',
  blast:'В радиусе '+BLAST+' урон делится между целями (+10).'
}
const actions={
  off:'Только перемещение. Стена прерывает рывок и снижает расход.',
  pulse:'Восемь снарядов летят во все стороны. Оставьте импульс в начале рывка, чтобы поймать преследователя.',
  copy:'Повторяет всю схему оружия, включая волны и эффекты. Отдельная перезарядка навыка.',
  orbit:'Два спутника делают три парных выстрела в направлении прицела при нажатии.'
}
const layouts={
  fan:'Потяните синюю точку, чтобы задать угол отдельного ствола.',
  manual:'Выберите ствол и нажмите на поле для поворота или перетащите точку.',
  row:'Стволы стреляют параллельно. У стены крайние стволы сдвигаются к герою.',
  ring:'Стволы распределены по кругу. Поворачивайте весь залп мышью.'
}

export function workshop(equip:(k:Kit)=>void){
  const stored=load()
  let saved=stored.saved
  const factory=()=>[...examples,...saved]
  const drafts=structuredClone(factory())
  let index=stored.selected,k=drafts[index],aux=false,mark=0,removing=false
  const list=el<HTMLSelectElement>('library')
  const confirm=el<HTMLDialogElement>('saveDialog')
  const name=el<HTMLInputElement>('kitName')
  const originalCount=examples.length
  const message=el('benchMessage')
  let displayedSkill=''
  function apply(){
    equip(structuredClone(k))
    const skill=k.action!=='off'?k.action:k.direction==='back'?'back':k.direction==='aim'?'aim':'dash'
    if(displayedSkill===skill)return
    displayedSkill=skill
    const glyph=icon(skill)
    glyph.classList.add('skillGlyph')
    el('dash').querySelector('svg')!.replaceWith(glyph)
  }
  const switches:(()=>void)[]=[]
  const demo=demonstration(el<HTMLCanvasElement>('preview'),(j,v)=>{
    if(k.layout!=='manual')manual()
    mark=j;k.angles[j]=v;refresh()
  })
  function manual(){
    mark=Math.min(mark,k.count-1)
    k.angles=Array.from({length:k.count},(_,i)=>Math.round(bearing(k,i)))
    k.layout='manual'
  }
  for(const b of document.querySelectorAll<HTMLElement>('#builder [data-symbol]'))b.prepend(icon(b.dataset.symbol!))

  function choices(group:string,items:Record<string,string>,active:(key:string)=>boolean,select:(key:string)=>void){
    for(const [key,title] of Object.entries(items)){
      const button=document.createElement('button')
      button.textContent=title
      if(paths[key])button.prepend(icon(key))
      if(key in effects)button.title=effects[key as keyof typeof effects]
      if(key in actions)button.title=actions[key as keyof typeof actions]
      button.onclick=()=>{select(key);refresh()}
      el(group).append(button)
      switches.push(()=>button.setAttribute('aria-pressed',String(active(key))))
    }
  }
  choices('layouts',{fan:'Веер',row:'Ряд',ring:'Круг',manual:'Свой'},v=>k.layout===v,v=>{
    if(v==='manual')manual()
    else k.layout=v as Kit['layout']
  })
  choices('effects',{bounce:'Рикошет',split:'Деление',blast:'Взрыв'},v=>k[v as keyof typeof effects],v=>{
    const key=v as keyof typeof effects
    k[key]=!k[key]
  })
  choices('directions',{move:'По ходу',aim:'По прицелу',back:'Назад',stay:'На месте'},v=>k.direction===v,v=>{
    k.direction=v as Kit['direction']
    if(v==='stay'&&k.action==='off')k.action='pulse'
  })
  choices('payloads',{off:'Без огня',pulse:'Импульс',copy:'Эхо',orbit:'Дроны'},v=>k.action===v,v=>{
    k.action=v as Kit['action']
    if(v==='off'&&k.direction==='stay')k.direction='move'
  })
  choices('origins',{start:'Место старта',end:'Вместе с героем'},v=>k.origin===v,v=>{k.origin=v as Kit['origin']})

  type Field='spread'|'count'|'speed'|'radius'|'power'|'curve'|'range'|'wait'|'force'|'cooldown'|'waves'|'angle'
  function knob(group:string,field:Field,title:string,min:number,max:number,unit=''){
    const label=document.createElement('label')
    const row=document.createElement('span')
    const value=document.createElement('b')
    row.append(title,value)
    const input=document.createElement('input')
    input.type='range';input.min=String(min);input.max=String(max)
    input.setAttribute('aria-label',title)
    label.append(row,input)
    el(group).append(label)
    input.oninput=()=>{
      const v=Number(input.value)
      if(field==='waves')k.delays=Array.from({length:v},(_,i)=>i*12)
      else if(field==='angle')k.angles[mark]=v
      else{
        if(field==='count'&&k.layout==='manual'){
          k.angles=Array.from({length:v},(_,i)=>k.angles[i]??Math.round((i/v-.5)*140))
          mark=Math.min(mark,v-1)
        }
        k[field]=v
      }
      refresh()
    }
    switches.push(()=>{
      label.hidden=(field==='angle'&&k.layout!=='manual')||(field==='spread'&&k.layout==='manual')
      const v=field==='waves'?k.delays.length:field==='angle'?k.angles[mark]??0:k[field]
      input.value=String(v)
      input.disabled=field==='spread'&&(k.layout!=='fan'||k.count===1)||field==='range'&&k.direction==='stay'||
        field==='force'&&k.action==='copy'
      input.style.setProperty('--pos',(v-min)/(max-min)*100+'%')
      value.textContent=input.disabled?'—':field==='cooldown'||field==='wait'?
        (v/HZ).toFixed(2).replace('.',',')+' с':v+unit
    })
  }
  knob('gunSliders','count','Стволы',1,9)
  knob('gunSliders','spread','Разброс',0,180,'°')
  knob('gunSliders','angle','Угол ствола',-180,180,'°')
  knob('gunSliders','waves','Волны',1,3)
  knob('gunSliders','power','Мощность',12,60)
  knob('gunSliders','speed','Скорость',10,26)
  knob('gunSliders','radius','Радиус',5,13)
  knob('gunSliders','curve','Поворот',-120,120,'°')
  knob('gunSliders','cooldown','Перезарядка',12,60)
  knob('moveSliders','range','Дальность',80,240)
  knob('abilitySliders','wait','Задержка',0,45)
  knob('abilitySliders','force','Мощность навыка',12,48)
  function menu(){
    list.replaceChildren()
    const options=factory()
    for(const [title,begin,end] of [['Готовые',0,originalCount],['Мои сборки',originalCount,options.length]] as const){
      if(begin===end)continue
      const group=document.createElement('optgroup')
      group.label=title
      for(let j=begin;j<end;j++)group.append(new Option(options[j].name,String(j)))
      list.append(group)
    }
    list.value=String(index)
  }
  function select(j:number){
    index=j;k=drafts[j];mark=0
    list.value=String(index)
    refresh()
  }
  function sync(){
    const next=load().saved
    if(JSON.stringify(next)===JSON.stringify(saved))return
    const local=next.map(item=>{
      const pos=saved.findIndex(old=>JSON.stringify(old)===JSON.stringify(item))
      return pos<0?structuredClone(item):drafts[originalCount+pos]
    })
    drafts.splice(originalCount,saved.length,...local)
    saved=next
    index=Math.max(0,drafts.findIndex(item=>item.name===k.name))
    k=drafts[index];mark=0
    menu()
  }
  list.onchange=()=>select(Number(list.value))
  el('weapon').onclick=()=>{aux=false;refresh()}
  el('ability').onclick=()=>{aux=true;refresh()}
  el('reset').onclick=()=>{drafts[index]=structuredClone(factory()[index]);select(index)}
  el('repeat').onclick=demo.reset
  function saveDialog(remove:boolean){
    removing=remove
    el('saveHeading').textContent=remove?'Удалить «'+k.name+'»?':'Сохранить сборку'
    name.value=index>=originalCount?k.name:''
    name.disabled=remove
    el('nameLabel').hidden=remove
    el('saveHint').textContent=remove?'Сборка будет удалена из этого браузера.':
      index>=originalCount?'Оставьте название, чтобы обновить сборку, или задайте новое для копии.':'Сборка сохранится в этом браузере.'
    el('confirmSave').textContent=remove?'Удалить':'Сохранить'
    confirm.showModal()
    if(!remove)name.focus()
  }
  el('saveKit').onclick=()=>saveDialog(false)
  el('removeKit').onclick=()=>saveDialog(true)
  el('cancelSave').onclick=()=>confirm.close()
  el<HTMLFormElement>('saveForm').onsubmit=e=>{
    e.preventDefault()
    const title=name.value.trim()
    const error=(msg:string)=>{el('saveHint').textContent=msg}
    if(removing){
      const next=saved.filter((_,i)=>i!==index-originalCount)
      const failure=persist(next,0,saved)
      if(failure)return error(failure)
      saved.splice(index-originalCount,1);drafts.splice(index,1);index=0
    }else{
      if(!title)return error('Введите название.')
      const existing=factory().findIndex(o=>o.name.toLowerCase()===title.toLowerCase())
      if(existing!==-1&&(existing<originalCount||existing!==index))return error('Название уже занято.')
      if(existing===-1&&saved.length>=LIMIT)return error('Хранятся 12 сборок. Удалите одну или обновите существующую.')
      const dest=existing===-1?drafts.length:index
      const copy=structuredClone({...k,name:title})
      const next=saved.slice()
      next[dest-originalCount]=copy
      const failure=persist(next,dest,saved)
      if(failure)return error(failure)
      if(dest!==index)drafts[index]=structuredClone(factory()[index])
      saved[dest-originalCount]=copy
      drafts[dest]=structuredClone(copy)
      index=dest
    }
    confirm.close();menu();select(index)
    message.textContent=removing?'Удалено':'Сохранено'
  }
  function refresh(){
    const problem=issue(k)
    const bad=!!problem||!validKit(k)
    message.textContent=bad?problem||'Проверьте параметры сборки.':comboWarning(k)
    message.classList.toggle('warn',!!message.textContent)
    for(const id of ['saveKit','asCode','try','applyKit'])el<HTMLButtonElement>(id).disabled=bad
    el('removeKit').hidden=index<originalCount
    el('gunTools').hidden=aux
    el('moveTools').hidden=!aux
    el('originRow').hidden=k.action==='off'
    el('weapon').setAttribute('aria-pressed',String(!aux))
    el('ability').setAttribute('aria-pressed',String(aux))
    for(const update of switches)update()
    el('barrels').hidden=k.layout!=='manual'
    if(k.layout==='manual'){
      el('barrels').replaceChildren(...k.angles.map((_,j)=>{
        const b=document.createElement('button')
        b.textContent=String(j+1);b.title='Ствол '+(j+1)
        b.setAttribute('aria-pressed',String(j===mark))
        b.onclick=()=>{mark=j;refresh()}
        return b
      }))
    }
    const n=shotCount(k),lo=Math.floor(k.power/n),hi=Math.ceil(k.power/n)
    const cost=shotCost(k),skill=abilityCost(k)
    const stats=aux?[[skill,'Энергия'],[k.action==='off'?0:k.action==='copy'?k.power:k.force,'Урон'],[(SKILL_COOLDOWN/HZ).toFixed(1).replace('.',',')+' с','Зарядка']]:
      [[cost,'Энергия'],[k.power,'Урон залпа'],[lo===hi?lo:lo+'–'+hi,k.split?'За осколок':'За снаряд']]
    el('benchStats').replaceChildren(...stats.map(([value,title])=>{
      const item=document.createElement('div'),num=document.createElement('strong')
      num.textContent=String(value);item.append(num,String(title))
      return item
    }))
    const active=(Object.keys(effects) as (keyof typeof effects)[]).filter(key=>k[key])
    el('guide').textContent=aux?actions[k.action]:
      [layouts[k.layout],...active.map(v=>effects[v])].join(' ')
    const total=cost+skill
    el('barText').textContent='Залп '+cost+'  +  навык '+skill+'  =  '+total+' / 100'
    el('barText').classList.toggle('warn',total>100)
    el('gunCost').style.width=Math.min(100,cost)+'%'
    el('moveCost').style.width=Math.max(0,Math.min(skill,100-cost))+'%'
    if(!bad)apply()
    demo.change(k,aux,mark)
  }
  menu();apply()
  return {
    open(fire:string,dash:string){
      sync()
      el('weapon').querySelector('kbd')!.textContent=fire
      el('ability').querySelector('kbd')!.textContent=dash
      refresh()
    },
    close(){
      // An invalid draft stays editable, while play keeps the last legal kit.
      if(validKit(k))persist(saved,index,saved)
    },
    tick:demo.tick
  }
}
