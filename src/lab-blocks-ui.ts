import {add,local,offered,remove,revise,sameGroup,tunedBy,type Edit,type Key,type Kind,type Op} from './lab-blocks.ts'
import {compile} from './lab-compiler.ts'
import {dashDirections} from './abilities.ts'
import {limits,type LabKey,type Trigger} from './lab.ts'

const names:Record<Kind,string>={create:'Запустить снаряд',dash:'Рывок героя',jump:'Прыгнуть к снаряду',turn:'Повернуть',split:'Разделить на осколки',
  charge:'Зарядить снаряд',launch:'Направить к прицелу',slow:'Замедлить',poison:'Отравить',drain:'Украсть энергию',
  stop:'Остановить',burst:'Взорвать',field:'Включить поле',shoot:'Выстрелить из объекта',push:'Притянуть (−), оттолкнуть (+)'}
const hues:Record<Kind,string>={create:'#ffc176',dash:'#20c9b0',jump:'#5fe0a8',turn:'#74d7ec',split:'#c099ff',stop:'#8fa6c8',
  charge:'#ffcf69',launch:'#74d7ec',slow:'#79dbff',poison:'#b5ed78',drain:'#ffcf69',burst:'#ff8b7a',field:'#99e4ba',shoot:'#eea3d8',push:'#9ec6ff'}
const events:[string,Trigger,LabKey?][]=[
  ['ЛКМ нажата','press','LMB'],['ЛКМ удерживается','hold','LMB'],['ЛКМ отпущена','release','LMB'],
  ['Space нажат','press','Space'],['Space удерживается','hold','Space'],['Space отпущен','release','Space'],
  ['Каждый шаг, все снаряды','tick'],['Каждый шаг, снаряды ЛКМ','tick','LMB'],['Каждый шаг, снаряды Space','tick','Space'],
  ['Попадание, все снаряды','hit'],['Попадание, снаряды ЛКМ','hit','LMB'],['Попадание, снаряды Space','hit','Space']]
const directions={move:'По ходу движения',aim:'К прицелу',back:'Назад от прицела',left:'Влево от прицела',right:'Вправо от прицела'}
const targets={cursor:'К курсору',nearest:'К ближайшему противнику',incoming:'К чужому выстрелу',home:'К своему герою'}
const modes={absorb:'Поглощает выстрелы',reflect:'Отражает выстрелы'}
const guards={always:'Каждый шаг',after:'Спустя время',near:'Когда цель рядом',both:'Спустя время, если цель рядом'}
const sliders:[Key,string,keyof typeof limits,string][]=[
  ['after','Через','after',' мс'],['near','Цель ближе','radius',''],
  ['speed','Скорость','speed',''],['energy','Энергия','energy',''],['angle','Угол','angle','°'],['bounces','Отскоки','bounces',''],['range','Дальность','range',''],
  ['nearest','Радиус поиска','radius',''],['rate','Поворот','rate','°/с'],['count','Осколки','count',''],['spread','Разлёт','spread','°'],
  ['percent','Замедление','percent','%'],['time','Время','time',' мс'],['amount','Энергия','amount',''],
  ['size','Радиус','size',''],['power','Сила','power',''],['interval','Пауза','interval',' мс'],['reach','Радиус','reach',''],['force','Сила','force','']]

// The text stays the only source of truth: a block edit asks for new text, and
// the owner calls render() after every change of the document.
export function blockEditor(host:HTMLElement,source:()=>string,
  write:(text:string,phase:'step'|'slide'|'settle',lost:boolean)=>void,refuse:(reason:string)=>void){
  let when=0
  // A slider does not redraw the cards, so an action must not use the list it was drawn from.
  const now=()=>compile(source()).ops
  function change(next:Edit|string,phase:'step'|'slide'='step'){
    const result=typeof next==='string'?next:revise(source(),next)
    if(typeof result==='string'){refuse(result);return false}
    write(result.source,phase,result.lost)
    return true
  }
  function button(title:string,sign:string,id:string,act:()=>void,off=false){
    const node=document.createElement('button')
    node.type='button'
    node.title=title;node.textContent=sign;node.disabled=off;node.dataset.id=id
    node.setAttribute('aria-label',title)
    node.onclick=act
    return node
  }
  function choice(title:string,items:Record<string,string>,value:string,id:string,pick:(key:string)=>void){
    const node=document.createElement('select')
    node.setAttribute('aria-label',title)
    node.dataset.id=id
    node.append(...Object.entries(items).map(([key,label])=>new Option(label,key,false,key===value)))
    node.onchange=()=>pick(node.value)
    return node
  }
  function slider(ops:Op[],index:number,key:Key,title:string,limit:keyof typeof limits,unit:string){
    const value=((ops[index] as Record<string,unknown>)[key]??0) as number
    const own=tunedBy(source(),index,ops[index],key),[min,max]=own??limits[limit]
    const row=document.createElement('label'),range=document.createElement('input'),out=document.createElement('b')
    Object.assign(range,{type:'range',min:String(min),max:String(max),step:'1',value:String(value)})
    range.dataset.id=index+':'+key
    range.setAttribute('aria-label',names[ops[index].op]+', '+title.toLowerCase())
    if(own)row.title='Автор разрешил от '+min+' до '+max
    out.textContent=value+unit
    range.oninput=()=>{
      if(change({set:index,op:{...now()[index],[key]:Number(range.value)} as Op},'slide'))out.textContent=range.value+unit
      else range.value=String((now()[index] as Record<string,unknown>)[key]??0)
    }
    range.onchange=()=>write(source(),'settle',false)
    row.append(title,range,out)
    return row
  }
  function card(ops:Op[],index:number,group:number[]){
    const op=ops[index],place=group.indexOf(index),node=document.createElement('div')
    const set=(fields:object)=>change({set:index,op:{...now()[index],...fields} as Op})
    node.className='block'
    node.dataset.op=String(index)
    node.style.setProperty('--hue',hues[op.op])
    const head=document.createElement('div'),title=document.createElement('strong')
    title.textContent=names[op.op]
    const launches=[...new Set(ops.filter(o=>o.op==='create').map(o=>o.handle))]
    head.append(title)
    // Names matter only when there is something to choose from.
    if(launches.length>1&&!local(op.event)&&op.op!=='dash'){
      if(op.op==='create'){
        const tag=document.createElement('span')
        tag.textContent=op.handle
        head.append(tag)
      }else head.append(choice('Какой снаряд',Object.fromEntries(launches.map(n=>[n,n])),op.handle,index+':handle',handle=>set({handle})))
    }
    const tools=document.createElement('div')
    const step=(to:number,sign:string,label:string)=>button(label,sign,index+':'+sign,()=>{
      if(change({swap:[index,group[to]]}))focus(group[to]+':'+sign)
    },to<0||to>=group.length)
    tools.append(step(place-1,'↑','Выполнять раньше'),step(place+1,'↓','Выполнять позже'),
      button('Удалить действие','×',index+':×',()=>{if(change(remove(now(),index)))focus(Math.max(0,index-1)+':×')}))
    head.append(tools)
    node.append(head)
    if(local(op.event)){
      const options=op.event==='hit'?{always:'При каждом попадании',after:'Спустя время'}:guards
      const guard=op.after===undefined?op.near===undefined?'always':'near':op.near===undefined?'after':'both'
      node.append(choice('Когда выполнять',options,guard,index+':guard',key=>set({
        after:key==='after'||key==='both'?now()[index].after??600:undefined,near:key==='near'||key==='both'?now()[index].near??100:undefined})))
    }
    else if(launches.length){
      // One name says nothing new, several have to be told apart.
      const one=launches.length===1,options:Record<string,string>={always:'Всегда'}
      for(const name of launches){
        options['+'+name]=one?'Если снаряд уже на поле':'Если '+name+' на поле'
        options['-'+name]=one?'Если снаряда нет на поле':'Если '+name+' нет на поле'
      }
      node.append(choice('При каком условии',options,op.alive!==undefined?'+'+op.alive:op.gone!==undefined?'-'+op.gone:'always',index+':check',key=>{
        const name=key.slice(1)
        if(!set({alive:key[0]==='+'?name:undefined,gone:key[0]==='-'?name:undefined}))render()
      }))
    }
    if(op.op==='turn'){
      const target=op.home?'home':op.nearest===undefined?'cursor':op.incoming?'incoming':'nearest'
      node.append(choice('Куда повернуть',targets,target,index+':target',key=>{
        const seeks=key==='nearest'||key==='incoming',radius=(now()[index] as {nearest?:number}).nearest
        set({home:key==='home'||undefined,nearest:seeks?radius??200:undefined,incoming:seeks?key==='incoming':undefined})
      }))
    }
    if(op.op==='dash')node.append(choice('Направление рывка',Object.fromEntries(dashDirections.map(d=>[d,directions[d]])),
      op.direction,index+':direction',direction=>set({direction})))
    if(op.op==='field')node.append(choice('Что делает поле',modes,op.mode,index+':mode',mode=>set({mode})))
    for(const [key,label,limit,unit] of sliders)if((op as Record<string,unknown>)[key]!==undefined||(key==='angle'||key==='bounces')&&op.op==='create')
      node.append(op.op==='charge'?slider(ops,index,key,'Энергия','charge','/с'):slider(ops,index,key,label,limit,unit))
    return node
  }
  function adder(){
    const box=document.createElement('div')
    box.className='blockAdd'
    const [,event,key]=events[when]
    const kinds:Record<string,string>={'':'+ Действие'}
    for(const kind of offered(event))kinds[kind]=names[kind]
    box.append(
      choice('Когда',Object.fromEntries(events.map(([title],i)=>[i,title])),String(when),'when',value=>{when=Number(value);render();focus('when')}),
      choice('Добавить действие',kinds,'','add',kind=>{
        if(!change(add(source(),now(),kind as Kind,event,key)))render()
        focus('add')
      }))
    return box
  }
  function focus(id:string){
    const at=(name:string)=>host.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(name)}"]`),node=at(id)
    // At the end of a group the same arrow is switched off, keep the keyboard on the card.
    ;(node?.disabled?at(id.replace(/[↑↓]/,sign=>sign==='↑'?'↓':'↑')):node)?.focus()
  }
  function render(){
    const ops=now(),top=host.scrollTop,parts:HTMLElement[]=[]
    const heads=ops.filter((op,i)=>ops.findIndex(o=>sameGroup(o,op))===i)
    for(const head of heads){
      const part=document.createElement('section'),title=document.createElement('h3')
      title.textContent=events.find(([,event,key])=>event===head.event&&key===head.key)![0]
      const group=ops.map((_,i)=>i).filter(i=>sameGroup(ops[i],head))
      part.append(title,...group.map(i=>card(ops,i,group)))
      parts.push(part)
    }
    host.replaceChildren(...parts,adder())
    host.scrollTop=top
  }
  return {render}
}
