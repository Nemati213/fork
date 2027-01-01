import {parse,type Node} from 'acorn'
import {compile,LabError} from './lab-compiler.ts'
import {watched,type Program,type LabKey,type Trigger} from './lab.ts'

// Blocks and code are two views of one program. A block edit describes the
// wanted commands, and revise() finds the text that compiles to exactly them.
export type Op=Program['ops'][number]
const keys=['event','key','op','handle','speed','energy','angle','bounces','rate','nearest','incoming','home','size','mode','power','interval','reach','force',
  'percent','time','amount','count','spread','direction','range','after','near','alive','gone'] as const
export type Key=typeof keys[number]
type Value=string|number|boolean|undefined
// Options of a launch that may be left out.
const optional=(key:Key)=>key==='angle'||key==='bounces'
// An absent option and false mean the same, a launch without an angle is straight.
function read(op:Op,key:Key){
  const value=(op as Partial<Record<Key,Value>>)[key]
  return value===false||optional(key)&&!value?undefined:value
}
// The handle is local to the handler.
export const local=(event:Trigger)=>event==='tick'||event==='hit'
const plain=(op:Op)=>JSON.stringify(keys.map(key=>key==='handle'&&local(op.event)?null:read(op,key)??null))
export const sameGroup=(a:Op,b:Op)=>a.event===b.event&&a.key===b.key
// Neighbours that watch one round: first everything of one side, then of the other. Only
// one side ever runs, so this order means the same and fits into an if with else.
function sides(ops:Op[],i:number){
  const name=watched(ops[i]),side=(op:Op)=>op.alive===undefined
  let end=i+1
  while(name!==undefined&&ops[end]&&sameGroup(ops[end],ops[i])&&watched(ops[end])===name)end++
  const part=ops.slice(i,end)
  return [part.filter(op=>side(op)===side(part[0])),part.filter(op=>side(op)!==side(part[0]))]
}
function tidy(ops:Op[]){
  const out:Op[]=[]
  while(out.length<ops.length)out.push(...sides(ops,out.length).flat())
  return out
}
const sameOps=(a:Op[],b:Op[])=>{
  const [x,y]=[tidy(a),tidy(b)]
  return x.length===y.length&&x.every((op,i)=>plain(op)===plain(y[i]))
}

function command(op:Op,name:string){
  switch(op.op){
    case 'create':return `${name} = projectile.create({ speed: ${op.speed}, energy: ${op.energy}${op.angle?', angle: '+op.angle:''}${op.bounces?', bounces: '+op.bounces:''} })`
    case 'jump':return `self.jump(${name})`
    case 'charge':return `${name}.charge(${op.rate})`
    case 'launch':return `${name}.launch(${op.speed})`
    case 'dash':return `self.dash("${op.direction}", ${op.range})`
    case 'turn':{
      const target=op.home?'self':op.nearest===undefined?'input.cursor':`${name}.${op.incoming?'incoming':'nearest'}(${op.nearest})`
      return `${name}.turnToward(${target}, ${op.rate})`
    }
    case 'slow':return `${name}.slow(${op.percent}, ${op.time})`
    case 'poison':case 'drain':return `${name}.${op.op}(${op.amount})`
    case 'split':return `${name}.split(${op.count}, ${op.spread})`
    case 'field':return `${name}.field(${op.size}, "${op.mode}")`
    case 'shoot':return `${name}.shoot(${op.power}, ${op.interval})`
    case 'push':return `${name}.push(${op.reach}, ${op.force})`
    default:return `${name}.${op.op}()`
  }
}
function body(ops:Op[],name:string){
  const lines:string[]=[]
  for(let i=0;i<ops.length;){
    const {after}=ops[i]
    let end=i+1
    while(after!==undefined&&ops[end]?.after===after)end++
    const inner=ops.slice(i,end).map(op=>(op.near===undefined?'':`if (${name}.near(${op.near})) `)+command(op,name))
    if(after===undefined)lines.push(...inner)
    else if(inner.length===1&&ops[i].near===undefined)lines.push(`if (${name}.age >= ${after}) ${inner[0]}`)
    else lines.push(`if (${name}.age >= ${after}) {`,...inner.map(l=>'  '+l),'}')
    i=end
  }
  return lines
}
// The same for commands of a button.
function checks(ops:Op[]){
  const lines:string[]=[]
  for(let i=0;i<ops.length;){
    const name=watched(ops[i]),[yes,no]=sides(ops,i).map(part=>part.map(op=>command(op,op.handle)))
    const test=`if (${ops[i].alive===undefined?'!':''}${name}.alive)`
    if(name===undefined)lines.push(yes[0])
    else if(yes.length===1&&no.length<2)lines.push(test+' '+yes[0],...no.map(l=>'else '+l))
    else lines.push(test+' {',...yes.map(l=>'  '+l),...(no.length?['} else {',...no.map(l=>'  '+l)]:[]),'}')
    i+=yes.length+no.length
  }
  return lines
}
const listed=(ops:Op[],name:string)=>local(ops[0].event)?body(ops,name):checks(ops)
function handler(ops:Op[]){
  const {event,key,handle}=ops[0],own=local(event)
  const args=(key?`"${key}", `:'')+(own?handle:'()')
  // Each command keeps the variable it works with. A projectile handler has one parameter for all.
  const lines=listed(ops,handle)
  return `on.${event}(${args} => {\n${lines.map(l=>'  '+l).join('\n')}\n})`
}
export function print(ops:Op[]){
  const names=[...new Set(ops.filter(op=>!local(op.event)&&op.op!=='dash').map(op=>op.handle))]
  const parts=names.length?['let '+names.join(', ')]:[]
  for(let i=0;i<ops.length;){
    let end=i+1
    while(end<ops.length&&sameGroup(ops[end],ops[i]))end++
    parts.push(handler(ops.slice(i,end)))
    i=end
  }
  return parts.join('\n\n')
}

// The text of a program that came as data, for example from another player. Its names were
// never checked as code, so they are replaced if the text would not compile to the same.
// Returns an empty text for data that cannot be written at all.
export function written({ops}:Program){
  const text=print(ops)
  try{if(sameOps(compile(text).ops,ops))return text}
  catch(e){if(!(e instanceof LabError))throw e}
  const names=new Map<string,string>()
  const named=(name:string)=>{
    if(!names.has(name))names.set(name,'shot'+(names.size+1))
    return names.get(name)!
  }
  const safe=print(ops.map(op=>({...op,handle:op.op==='dash'?op.handle:local(op.event)?'p':named(op.handle),
    ...(op.alive!==undefined&&{alive:named(op.alive)}),...(op.gone!==undefined&&{gone:named(op.gone)})})))
  try{compile(safe);return safe}
  catch(e){
    if(!(e instanceof LabError))throw e
    return ''
  }
}

type Tree=Node & Record<string,any>
type Command={expr:Tree,path:Tree[],fn:Tree}
const whole=(n:Tree):number=>n.type==='UnaryExpression'?-n.argument.value:n.value
type Constant={value?:Tree,range?:[number,number]}
type Cut={from:number,to:number,insert:string}

// Where the commands of a valid program are written, in the order of the compiler.
function outline(source:string){
  let comments=0
  const tree=parse(source,{ecmaVersion:2022,locations:true,sourceType:'module',onComment:()=>{comments++}}) as unknown as Tree
  const commands:Command[]=[],constants=new Map<string,Constant>(),uses=new Map<string,number>()
  function count(node:Tree){
    if(node.type==='Identifier')uses.set(node.name,(uses.get(node.name)??0)+1)
    for(const [key,value] of Object.entries(node)){
      // Names of options and methods are not variables.
      if(!node.computed&&(node.type==='Property'&&key==='key'||node.type==='MemberExpression'&&key==='property'))continue
      if(node.type==='VariableDeclarator'&&key==='id')continue
      for(const child of Array.isArray(value)?value:[value])if(child&&typeof child.type==='string')count(child)
    }
  }
  count(tree)
  for(const node of tree.body as Tree[]){
    if(node.type==='VariableDeclaration'&&node.kind==='const')for(const {id,init} of node.declarations)
      constants.set(id.name,init.type==='CallExpression'?{value:init.arguments[0],range:init.arguments.slice(1).map(whole)}:init.type==='Identifier'?{}:{value:init})
    if(node.type!=='ExpressionStatement')continue
    const fn=node.expression.arguments.at(-1) as Tree
    const visit=(stmt:Tree,path:Tree[])=>{
      if(stmt.type==='ExpressionStatement')commands.push({expr:stmt.expression,path:[...path,stmt],fn})
      else if(stmt.type==='BlockStatement')for(const child of stmt.body)visit(child,path)
      else if(stmt.type==='IfStatement')for(const side of [stmt.consequent,stmt.alternate])if(side)visit(side,[...path,stmt])
    }
    if(fn.body.type==='BlockStatement')visit(fn.body,[node])
    else commands.push({expr:fn.body,path:[node],fn})
  }
  // The largest statements that hold these commands and nothing else.
  function units(indices:number[],inside=false){
    const mine=new Set(indices),found=new Set<Tree>()
    for(const i of indices){
      const node=commands[i].path.slice(inside?1:0).find(n=>commands.every((c,j)=>mine.has(j)||!c.path.includes(n)))
      if(node)found.add(node)
    }
    return [...found]
  }
  function locate(i:number,op:Op,key:Key):{node:Tree,name?:string}|undefined{
    const {expr,path}=commands[i],args=expr.arguments as Tree[]
    if(key==='after')return {node:path.find(n=>n.type==='IfStatement'&&n.test.type==='BinaryExpression')?.test.right}
    if(key==='near')return {node:path.find(n=>n.type==='IfStatement'&&n.test.type==='CallExpression')?.test.arguments[0]}
    if(op.op==='create'){
      const p=(expr.right.arguments[0].properties as Tree[]).find(p=>p.key.name===key)
      return p&&{node:p.value,...(p.shorthand&&{name:key})}
    }
    if(key==='handle')return {node:op.op==='jump'?args[0]:expr.callee.object}
    if(op.op==='turn')return key==='rate'?{node:args[1]}:key==='nearest'?{node:args[0].arguments?.[0]}:undefined
    const order:Partial<Record<Op['op'],Key[]>>={dash:['direction','range'],split:['count','spread'],field:['size','mode'],shoot:['power','interval'],push:['reach','force'],
      charge:['rate'],launch:['speed'],slow:['percent','time'],poison:['amount'],drain:['amount']}
    const place=order[op.op]?.indexOf(key)??-1
    return place<0?undefined:{node:args[place]}
  }
  // The constant behind a number, if this command is the only one that reads it.
  function own(node:Tree){
    const c=node.type==='Identifier'?constants.get(node.name):undefined
    return c?.value&&uses.get(node.name)===1?c:undefined
  }
  return {tree,commands,constants,comments:()=>comments,units,locate,own,text:(n:Node)=>source.slice(n.start,n.end)}
}
type Outline=ReturnType<typeof outline>
const patch=(source:string,cuts:Cut[])=>[...cuts].sort((a,b)=>b.from-a.from)
  .reduce((text,c)=>text.slice(0,c.from)+c.insert+text.slice(c.to),source)

export type Edit={set:number,op:Op}|{cut:number[]}|{swap:[number,number]}|{add:Op}
export function edited(ops:Op[],edit:Edit):Op[]{
  if('set' in edit)return ops.map((op,i)=>i===edit.set?edit.op:op)
  if('cut' in edit)return ops.filter((_,i)=>!edit.cut.includes(i))
  if('swap' in edit){
    const next=[...ops],[a,b]=edit.swap
    ;[next[a],next[b]]=[next[b],next[a]]
    return next
  }
  const last=ops.map(o=>sameGroup(o,edit.add)).lastIndexOf(true)
  return last<0?[...ops,edit.add]:[...ops.slice(0,last+1),edit.add,...ops.slice(last+1)]
}

const guarded=(name:string,after:string|undefined,near:string|undefined,code:string,indent:string)=>{
  const inner=near===undefined?code:`if (${name}.near(${near})) ${code}`
  return after===undefined?inner:near===undefined?`if (${name}.age >= ${after}) ${inner}`:
    `if (${name}.age >= ${after}) {\n${indent}  ${inner}\n${indent}}`
}
const spaces=(node:Node)=>' '.repeat(node.loc!.start.column)

function setCuts(o:Outline,i:number,was:Op,now:Op):Cut[]|undefined{
  const {expr,path,fn}=o.commands[i],name=String(fn.params[0]?.name??was.handle),cuts:Cut[]=[]
  const written=(key:Key)=>{
    const node=read(was,key)!==undefined&&read(was,key)===read(now,key)?o.locate(i,was,key)?.node:undefined
    return node?o.text(node):read(now,key)===undefined?undefined:String(read(now,key))
  }
  const has=(op:Op,key:Key)=>read(op,key)!==undefined
  const target=was.op==='turn'&&now.op==='turn'&&(was.home!==now.home||has(was,'nearest')!==has(now,'nearest')||!was.incoming!==!now.incoming)
  if(has(was,'after')!==has(now,'after')||has(was,'near')!==has(now,'near')){
    const [unit]=o.units([i],true)
    if(!unit)return [{from:expr.start,to:expr.end,insert:`{\n  ${guarded(name,written('after'),written('near'),o.text(expr),'  ')}\n}`}]
    // The time may be shared with the neighbours and stay outside.
    const shared=path.slice(0,path.indexOf(unit)).some(n=>n.type==='IfStatement')
    if(shared&&was.after!==now.after)return
    return [{from:unit.start,to:unit.end,insert:guarded(name,shared?undefined:written('after'),written('near'),o.text(expr),spaces(unit))}]
  }
  if(read(was,'alive')!==read(now,'alive')||read(was,'gone')!==read(now,'gone')){
    const [unit]=o.units([i],true),code=(pad:string)=>checks([now]).join('\n'+pad).replace(command(now,now.handle),()=>o.text(expr))
    if(!unit)return [{from:expr.start,to:expr.end,insert:`{\n  ${code('  ')}\n}`}]
    // Only a new text can take a command out of a condition it shares.
    if(path.slice(0,path.indexOf(unit)).some(n=>n.type==='IfStatement'))return
    return [{from:unit.start,to:unit.end,insert:code(spaces(unit))}]
  }
  for(const key of keys){
    if(read(was,key)===read(now,key)||key==='home'||key==='incoming'||target&&key==='nearest'||key==='handle'&&local(was.event))continue
    const value=read(now,key)??(optional(key)?0:undefined),place=o.locate(i,was,key),node=place?.node
    if(value===undefined)return
    if(!node&&optional(key)){
      const at=(expr.right.arguments[0].properties as Tree[]).at(-1)!.end
      cuts.push({from:at,to:at,insert:`, ${key}: ${value}`})
      continue
    }
    if(!node)return
    const c=o.own(node)
    if(c&&(!c.range||(value as number)>=c.range[0]&&(value as number)<=c.range[1]))
      cuts.push({from:c.value!.start,to:c.value!.end,insert:String(value)})
    else cuts.push({from:node.start,to:node.end,
      insert:(place.name?place.name+': ':'')+(typeof value==='string'&&key!=='handle'?JSON.stringify(value):String(value))})
  }
  // The sensor in the brackets belongs to the same projectile.
  if(was.op==='turn'&&!local(was.event)&&was.handle!==now.handle&&was.nearest!==undefined&&!target){
    const node=expr.arguments[0].callee.object as Tree
    cuts.push({from:node.start,to:node.end,insert:now.handle})
  }
  if(target&&now.op==='turn'){
    const node=expr.arguments[0] as Tree
    cuts.push({from:node.start,to:node.end,insert:now.home?'self':now.nearest===undefined?'input.cursor':
      `${local(was.event)?name:now.handle}.${now.incoming?'incoming':'nearest'}(${written('nearest')})`})
  }
  return cuts
}
function cutsFor(source:string,o:Outline,old:Op[],edit:Edit):Cut[]|undefined{
  if('set' in edit)return setCuts(o,edit.set,old[edit.set],edit.op)
  if('swap' in edit){
    const [a,b]=edit.swap.map(i=>o.units([i],true)[0])
    if(!a||!b)return
    const range=(n:Tree)=>({from:n.start,to:n.end-Number(source[n.end-1]===';')})
    const [x,y]=[range(a),range(b)]
    return [{...x,insert:source.slice(y.from,y.to)},{...y,insert:source.slice(x.from,x.to)}]
  }
  if('cut' in edit)return o.units(edit.cut).map(n=>{
    let {start:from,end:to}=n
    const line=source.lastIndexOf('\n',from-1)+1,rest=/^[ \t]*(\n|$)/.exec(source.slice(to))
    if(!source.slice(line,from).trim()&&rest){from=line;to+=rest[0].length}
    // Do not leave two empty lines where a whole handler was.
    if(source.slice(0,from).endsWith('\n\n')&&(source[to]==='\n'||to===source.length))from--
    return {from,to,insert:''}
  })
  const op=edit.add,cuts:Cut[]=[]
  if(op.op==='create'){
    const end=(o.tree.body as Tree[]).filter(n=>n.type==='VariableDeclaration'&&n.kind==='let').at(-1)?.declarations.at(-1).end
    cuts.push(end===undefined?{from:0,to:0,insert:'let '+op.handle+'\n\n'}:{from:end,to:end,insert:', '+op.handle})
  }
  const last=old.map(x=>sameGroup(x,op)).lastIndexOf(true)
  if(last<0){
    const end=source.trimEnd().length
    const handle=local(op.event)?['p','it','item'].find(n=>!o.constants.has(n))??op.handle:op.handle
    return [...cuts,{from:end,to:source.length,insert:'\n\n'+handler([{...op,handle}])}]
  }
  const {path,fn}=o.commands[last],name=local(op.event)?fn.params[0].name:op.handle
  if(!path[1])return [...cuts,{from:fn.body.start,to:fn.body.end,insert:`{\n  ${o.text(fn.body)}\n  ${listed([op],name).join('\n  ')}\n}`}]
  // A comment at the end of the line belongs to the command before it.
  const at=path[1].end+(/^[ \t]*(\/\/[^\n]*)?(?=\n)/.exec(source.slice(path[1].end))?.[0].length??0)
  return [...cuts,{from:at,to:at,insert:'\n'+spaces(path[1])+listed([op],name).join('\n'+spaces(path[1]))}]
}

// The author's own slider behind one number of a command, if there is one.
export function tunedBy(source:string,index:number,op:Op,key:Key){
  const o=outline(source),node=o.locate(index,op,key)?.node
  return node&&o.own(node)?.range
}

// Change the text so that it compiles to exactly the edited commands. Comments
// and names around the edit survive, only a rare edit has to print the program
// anew. Returns a reason when the commands cannot work together.
export function revise(source:string,edit:Edit):{source:string,lost:boolean}|string{
  const old=compile(source).ops,next=edited(old,edit),whole=next.length?print(next):''
  if(sameOps(old,next)&&!('swap' in edit))return {source,lost:false}
  try{compile(whole)}
  catch(e){
    if(!(e instanceof LabError))throw e
    return e.message
  }
  const o=outline(source),cuts=cutsFor(source,o,old,edit)
  if(cuts){
    const text=patch(source,cuts)
    try{
      if(sameOps(compile(text).ops,next))return {source:text,lost:'set' in edit&&outline(text).comments()<o.comments()}
    }catch(e){
      if(!(e instanceof LabError))throw e
      // The rest of the text forbids this number. Better refuse than drop its settings.
      if('set' in edit)return e.message
    }
  }
  return {source:whole,lost:o.comments()>0||[...o.constants.values()].some(c=>c.range)}
}

export type Kind=Op['op']
export const names:Record<Kind,string>={create:'Запустить снаряд',dash:'Рывок героя',jump:'Прыгнуть к снаряду',turn:'Повернуть',split:'Разделить на осколки',
  charge:'Зарядить снаряд',launch:'Направить к прицелу',slow:'Замедлить',poison:'Отравить',drain:'Украсть энергию',
  stop:'Остановить',burst:'Взорвать',field:'Включить поле',shoot:'Выстрелить из объекта',push:'Притянуть (−), оттолкнуть (+)'}
// Hold repeats every step, so a launch there waits until its last round is gone.
export const offered=(event:Trigger):Kind[]=>event==='tick'?['turn','stop','burst','split','shoot','push','field']:
  event==='hit'?['slow','poison','drain','split','burst']:
  event==='hold'?['create','charge','launch','turn','shoot','push','split','stop','burst','field']:
    ['create','dash','jump','turn','split','stop','launch','burst','field','shoot','push']
const fresh={
  create:{speed:300,energy:30},dash:{direction:'move',range:150},turn:{rate:180},split:{count:6,spread:60},
  charge:{rate:60},launch:{speed:800},slow:{percent:40,time:1000},poison:{amount:15},drain:{amount:15},
  stop:{},burst:{},jump:{},field:{size:45,mode:'absorb'},shoot:{power:8,interval:700},push:{reach:150,force:-150}
} as const
export function add(source:string,ops:Op[],kind:Kind,event:Trigger,key?:LabKey):Edit|string{
  const made=ops.filter((op):op is Op & {op:'create'}=>op.op==='create')
  let handle='self'
  if(local(event))handle='p'
  else if(kind==='create'){
    const taken=(name:string)=>new RegExp('\\b'+name+'\\b').test(source)
    handle='shot'
    for(let n=2;taken(handle);n++)handle='shot'+n
  }else if(kind!=='dash'){
    const own=made.filter(op=>op.key===key).at(-1)??made.at(-1)
    if(!own)return 'Сначала добавьте запуск снаряда.'
    handle=own.handle
  }
  // On every step an unconditional burst would fire at the muzzle.
  const guard=event!=='tick'?{}:kind==='stop'||kind==='split'?{after:600}:kind==='burst'?{near:100}:{}
  const aim=event==='tick'&&kind==='turn'?{nearest:200,incoming:false}:event==='hold'&&kind==='create'?{gone:handle}:{}
  return {add:{event,...(key&&{key}),line:1,op:kind,handle,...fresh[kind],...aim,...guard} as Op}
}
// Commands of a removed launch would have nothing to act on.
export function remove(ops:Op[],index:number):Edit|string{
  const gone=ops[index],only=gone.op==='create'&&!ops.some((op,i)=>i!==index&&op.op==='create'&&op.handle===gone.handle)
  const cut=ops.map((_,i)=>i).filter(i=>i===index||only&&!local(ops[i].event)&&ops[i].handle===gone.handle)
  // A condition of somebody else would lose its round. What to do instead is up to the author.
  return only&&ops.some((op,i)=>!cut.includes(i)&&watched(op)===gone.handle)?
    'От снаряда '+gone.handle+' зависит условие другого действия. Сначала измените его.':{cut}
}
