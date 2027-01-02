import {BLAST,HZ,price,WALK} from './abilities.ts'
import {R} from './map.ts'
import {calm,CHARGE_REACH,FUSE,JUMP_COST,JUMP_WAIT,launchCost,lifetime,limits,slowCost,turnRate,venom,watched,type LabKey,type Program,type Trigger} from './lab.ts'
import {local,names,sameGroup,type Op} from './lab-blocks.ts'

// A program retold for somebody who does not read code. Plain words come first and the numbers
// stay apart in note. ops are the places of the commands in the program, the range lights them.
export type Line={text:string,note?:string,ops:number[]}
// Several lines under one condition. A single line carries its condition itself.
export type Part={lead?:string,lines:Line[]}
export type Chapter={title:string,parts:Part[]}

type Create=Op & {op:'create'}
// still is a launch with a stop right after it, volley is several launches that differ only in angle.
type Item={op:Op,ops:number[],still?:boolean,volley?:Create[]}
// about is the round a line speaks of, so the next line may call it "он".
type Clause={who:string,verb:string,note?:string,about?:string}
const buttons:Record<LabKey,string>={LMB:'ЛКМ',Space:'Space',E:'E'}
const order:Trigger[]=['press','hold','release','tick','hit']
const plural=new Intl.PluralRules('ru')
const shards=(n:number)=>{
  const form=plural.select(n)
  return n+' '+(form==='one'?'осколок':form==='few'?'осколка':'осколков')
}
const decimal=(n:number)=>String(Math.round(n*100)/100).replace('.',',')
const seconds=(ms:number)=>decimal(ms/1000)+' с'
// What a stop takes from a round.
const brake=(speed:number)=>Math.ceil(speed/300)
const capital=(s:string)=>s[0].toUpperCase()+s.slice(1)
const shared='урон разделят враги в радиусе '+BLAST
export const scale='Герой шириной '+2*R+' единиц, пешком проходит '+Math.round(WALK*HZ)+' в секунду. Запас энергии до 100, он восстанавливается сам. Снаряд исчезает через '+lifetime/HZ+' с.'

// Against the walk of a hero.
const pace=(speed:number,end:string)=>{
  const word=speed<=WALK*HZ?'медленн':speed>=3*WALK*HZ?'очень быстр':speed>=2*WALK*HZ?'быстр':''
  return word&&word+end+' '
}
const aside=(angle:number)=>' на '+Math.abs(angle)+'° '+(angle<0?'левее':'правее')+' прицела'
function fan(volley:Create[]){
  const angles=volley.map(op=>op.angle??0).sort((a,b)=>a-b),n=angles.length,wide=angles[n-1]-angles[0]
  const even=angles.every((a,i)=>Math.abs((i+1<n?angles[i+1]:angles[0]+360)-a-360/n)<2)
  const middle=Math.round((angles[0]+angles[n-1])/2)
  return even?{text:' во все стороны',note:''}:{text:(wide?' веером':' разом')+(Math.abs(middle)>1?aside(middle):''),note:wide?'угол '+wide+'°, ':''}
}

// Two commands of one event that never run together.
const apart=(a:Op,b:Op)=>a.alive!==undefined&&a.alive===b.gone||a.gone!==undefined&&a.gone===b.alive
// a has run for sure whenever b runs.
const covers=(a:Op,b:Op)=>a.near===undefined&&(a.after??0)<=(b.after??0)&&
  (a.alive===undefined||a.alive===b.alive)&&(a.gone===undefined||a.gone===b.gone)
const ends=(op:Op)=>['split','burst','jump'].includes(op.op)

export function retell({ops}:Program):Chapter[]{
  const made=ops.filter((op):op is Create=>op.op==='create')
  const makers=[...new Set(made.map(op=>op.key))],handles=new Set(made.map(op=>op.handle))
  const input=ops.filter(op=>!local(op.event))
  // A name is worth reading only if it could mean two rounds.
  const plain=(name:string)=>{
    const keys=new Set(input.filter(op=>op.handle===name||watched(op)===name).map(op=>op.key))
    return handles.size<2||keys.size<2&&made.every(op=>op.handle===name||!keys.has(op.key))
  }
  const tag=(name:string)=>plain(name)?'':' «'+name+'»'
  const mentioned=(name:string)=>input.some(op=>op.op!=='create'&&op.handle===name||watched(op)===name)
  // Rounds that a handler of a projectile works for.
  const reach=(op:Op)=>made.filter(m=>local(op.event)?op.key===undefined||m.key===op.key:m.handle===op.handle)
  // The slowest this round can be. Speed takes strength from turns, pulls and shields.
  function slowest(op:Op){
    const mine=reach(op),own=new Set(mine.map(m=>m.handle))
    return Math.min(...mine.map(m=>m.speed),...ops.flatMap(o=>o.op==='launch'&&own.has(o.handle)?[o.speed]:
      o.op==='stop'&&(local(o.event)||own.has(o.handle))?[0]:[]))/HZ
  }
  const weaker=(now:number,full:number,unit='')=>Math.floor(now)<full?Math.floor(now)+unit+' вместо '+full+', мешает скорость':full+unit

  function clause({op,still,volley}:Item,group:Op[],last?:string):Clause{
    const own=local(op.event),loop=op.event==='tick'||op.event==='hold',many=own&&new Set(reach(op).map(m=>m.handle)).size>1
    const at=group.indexOf(op),begin=op.after?'начнёт':'будет',name=tag(op.handle)
    const near=op.near===undefined?'':loop&&['turn','push','shoot'].includes(op.op)?', пока враг ближе '+op.near:', как только враг окажется ближе '+op.near
    const gone=group.some((o,i)=>o!==op&&ends(o)&&(own?(o.after??0)<(op.after??0)||i<at:i<at&&o.handle===op.handle)&&covers(o,op)&&
      !group.slice(i+1,Math.max(at,0)).some(m=>m.op==='create'&&m.handle===op.handle&&!apart(m,op)))
    if(gone&&op.op==='jump')return {who:'прыжок',verb:'отменит всё событие: снаряда уже нет'}
    if(gone&&op.op!=='create'&&op.op!=='dash')return {who:'команда',verb:'«'+names[op.op]+'» не сработает: снаряда уже нет'}
    const makes=(list:Op[])=>list.some(m=>m.op==='create'&&m.handle===op.handle&&!apart(m,op))
    const former=!own&&op.alive!==op.handle&&!makes(group.slice(0,at))&&makes(group.slice(at))
    const id=own?'':op.handle,who=last===id||!own&&op.alive===op.handle?'он':many?'каждый снаряд':(former?'прежний ':'')+'снаряд'+(own?'':name)
    const round=(verb:string,note?:string):Clause=>({who,verb:verb+near,note,about:id})
    switch(op.op){
      case 'create':{
        const moved=group.slice(0,at).some(o=>(o.op==='dash'||o.op==='jump')&&covers(o,op)),called=mentioned(op.handle)?name:''
        const cost=launchCost(op)+' энергии, ',about=op.handle,from=moved?'с нового места ':''
        // In on.hold an unconditional launch repeats on every step.
        const often=op.event==='hold'&&op.gone!==op.handle?HZ+' раз в секунду ':''
        const {angle=0,bounces=0}=op,hops=bounces?' и до '+bounces+(bounces===1?' раза':' раз')+' отск'+(volley?'очат':'очит')+' от стен':''
        if(volley){
          const sum=(of:(op:Create)=>number)=>volley.reduce((n,o)=>n+of(o),0),{text,note}=fan(volley),n=volley.length
          return {who:often+from+'вылетят',verb:n+' '+pace(op.speed,'ых')+(plural.select(n)==='few'?'снаряда':'снарядов')+text+hops,
            note:note+'на всех '+sum(launchCost)+' энергии и '+sum(o=>o.energy)+' урона, скорость '+op.speed}
        }
        if(still)return {who:moved?'на новом месте героя':'на месте героя',verb:'появится неподвижный снаряд'+called,
          note:cost+(op.energy-brake(op.speed))+' урона',about}
        return {who:often+from+'вылетит',verb:pace(op.speed,'ый')+'снаряд'+called+(!angle?'':Math.abs(angle)===180?' назад':aside(angle))+hops,
          note:cost+op.energy+' урона, скорость '+op.speed,about}
      }
      case 'dash':return {who:'герой',verb:{move:'рванёт туда, куда идёт',aim:'рванёт к прицелу',back:'отскочит назад от прицела',
        left:'рванёт влево от прицела',right:'рванёт вправо от прицела'}[op.direction],
        note:'на '+op.range+', до '+price(op.range)+' энергии'+(op.direction==='move'?', с места — к прицелу':'')}
      case 'jump':return {who:'герой',verb:'окажется на месте '+(former?'прежнего ':'')+'снаряда'+name+', а снаряд исчезнет',
        note:'от '+JUMP_COST+' энергии, дальше — дороже, не раньше '+decimal(JUMP_WAIT/HZ)+' с после запуска или остановки'}
      case 'turn':{
        const goal=op.home?'к герою':op.nearest===undefined?'к курсору':op.incoming?'к ближайшему чужому выстрелу':'к ближайшему врагу'
        const look=op.nearest===undefined?'':'ищет в радиусе '+op.nearest+', ',rate=turnRate(op.rate,slowest(op))
        return loop?round(begin+' поворачивать '+goal,look+'до '+weaker(rate,op.rate,'° в секунду')):
          round('чуть довернёт '+goal,look+'не больше чем на '+decimal(rate/HZ)+'°')
      }
      case 'charge':return {who:'герой',verb:'будет передавать энергию снаряду'+name,
        note:op.rate+' в секунду, урон растёт до '+limits.energy[1]+', держитесь не дальше '+(slowest(op)?R:CHARGE_REACH),about:op.handle}
      case 'launch':return round('полетит к курсору','скорость '+op.speed+', урон меньше на '+Math.ceil(op.speed/100))
      case 'stop':return round('остановится')
      case 'field':return round('включит '+(op.mode==='reflect'?'отражающий':'поглощающий')+' щит',
        'радиус '+weaker(op.size*calm(slowest(op)),op.size)+', '+(op.mode==='reflect'?'возвращает чужие выстрелы':'глотает чужие выстрелы'))
      case 'shoot':return round(loop?begin+' стрелять вперёд':'выстрелит вперёд',
        (loop?'раз в '+seconds(op.interval)+', ':'')+'каждая пуля берёт у него '+op.power+' энергии и наносит столько же урона')
      case 'push':return op.force?round(loop?begin+(op.force<0?' тянуть врагов к себе':' отталкивать врагов'):op.force<0?'на миг потянет врагов к себе':'на миг оттолкнёт врагов',
        'в радиусе '+op.reach+', сила '+weaker(Math.abs(op.force)*calm(slowest(op)),Math.abs(op.force))):round('никого не сдвинет','сила 0')
      case 'split':{
        if(op.event==='hit')return {who:'снаряд',verb:'пройдёт насквозь и разделится на '+shards(op.count),
          note:'угол '+op.spread+'°, врагу достанется 1/'+(op.count+1)+' урона'}
        const into=shards(op.count),note='урон делится между ними'
        return op.spread===360?round('разлетится на '+into+' во все стороны',note):
          round('разделится на '+into+(op.spread?' веером':' по прямой'),(op.spread?'угол '+op.spread+'°, ':'')+note)
      }
      case 'burst':return op.event==='hit'?{who:'снаряд',verb:'сразу взорвётся',note:'урон меньше на 4, '+shared}:
        round('взорвётся','на месте, через '+decimal(FUSE/HZ)+' с, '+shared)
      case 'slow':return {who:'враг',verb:'замедлится',note:'на '+op.percent+'% в течение '+seconds(op.time)+', удар слабее на '+slowCost(op)}
      case 'poison':return {who:'враг',verb:'получит яд',note:venom(op.amount)+' урона постепенно, удар слабее на '+op.amount}
      case 'drain':return {who:'герой',verb:'заберёт энергию врага',note:'до '+op.amount+', удар слабее на '+op.amount}
    }
  }

  function lead(op:Op){
    if(local(op.event))return !op.after?'':op.event==='hit'?'если снаряд летел '+seconds(op.after)+' и дольше':'через '+seconds(op.after)
    const name=watched(op),hold=op.event==='hold'
    return name===undefined?'':op.alive===name?(hold?'пока':'если')+' снаряд'+tag(name)+' на поле':
      (hold?'когда':'если')+' снаряда'+tag(name)+' нет на поле'
  }
  function part(items:Item[],group:Op[]):Part{
    const when=lead(items[0].op),tick=items[0].op.event==='tick',lines:Line[]=[]
    let last:string|undefined,subject=''
    for(const item of items){
      const c=clause(item,group,last)
      // After a shared condition "через 1 с снаряд:" every line starts with its verb.
      const bare=tick&&when&&items.length>1&&c.about!==undefined
      if(bare&&!subject)subject=' '+c.who
      const text=bare?c.verb:c.who+' '+c.verb
      last=c.about
      lines.push({text,...(c.note&&{note:c.note}),ops:item.ops})
    }
    if(when&&lines.length===1)lines[0].text=when+(tick?' ':', ')+lines[0].text
    if(when&&lines.length>1)return {lead:capital(when+subject),lines}
    for(const line of lines)line.text=capital(line.text)
    return {lines}
  }

  const heads=ops.filter((op,i)=>ops.findIndex(o=>sameGroup(o,op))===i)
  const keys=[...new Set(ops.flatMap(op=>op.key??[]))]
  // The story of one button goes together, with what its rounds do on their own.
  const scope=(op:Op)=>op.key??(makers.length===1?makers[0]:undefined)
  const rank=(op:Op)=>{
    const key=scope(op)
    return (key?keys.indexOf(key):keys.length)*order.length+order.indexOf(op.event)
  }
  return heads.sort((a,b)=>rank(a)-rank(b)).map(head=>{
    const indices=ops.map((_,i)=>i).filter(i=>sameGroup(ops[i],head)),group=indices.map(i=>ops[i])
    const key=head.key&&buttons[head.key],whose=key?makers.some(k=>k!==head.key)?' '+key:'':makers.length>1?' любой кнопки':''
    const rounds=reach(head),many=new Set(rounds.map(m=>m.handle)).size>1
    const title=head.event==='press'?'Нажмите '+key:head.event==='hold'?'Держите '+key:head.event==='release'?'Отпустите '+key:
      head.event==='tick'?'Пока '+(many?'снаряды':'снаряд')+whose+' на поле':'Снаряд'+whose+' попал во врага'
    if(local(head.event)&&!rounds.length)
      return {title,parts:[{lines:[{text:'Не сработает: '+(key??'программа')+' не запускает снарядов',ops:indices}]}]}
    const items:Item[]=[],together=(a:Op,b?:Op)=>!!b&&a.alive===b.alive&&a.gone===b.gone
    for(let n=0;n<group.length;){
      const op=group[n],next=group[n+1]
      let end=n+1
      if(op.op==='create'){
        const twin=(o?:Op):o is Create=>together(op,o)&&o!.op==='create'&&o!.speed===op.speed&&(o!.bounces||0)===(op.bounces||0)&&!mentioned(o!.handle)
        if(twin(op))while(twin(group[end]))end++
        if(end-n<3)end=n+1
      }
      const volley=end-n>1?group.slice(n,end) as Create[]:undefined
      const still=!volley&&op.op==='create'&&!op.angle&&!op.bounces&&together(op,next)&&next.op==='stop'&&
        next.handle===op.handle&&op.energy>brake(op.speed)
      if(still)end++
      items.push({op,ops:indices.slice(n,end),still,volley})
      n=end
    }
    const parts:Part[]=[],same=(a:Op,b:Op)=>(a.after||0)===(b.after||0)&&a.alive===b.alive&&a.gone===b.gone
    for(let n=0;n<items.length;){
      let end=n+1
      while(end<items.length&&same(items[end].op,items[n].op))end++
      parts.push(part(items.slice(n,end),group))
      n=end
    }
    return {title,parts}
  })
}
