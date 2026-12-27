import {parse,type Node} from 'acorn'
import {compile,LabError,paramsOf} from './lab-compiler.ts'
import type {Program,LabKey,Trigger} from './lab.ts'

// Blocks and code are two views of one program. A block edit describes the
// wanted commands, and revise() finds the text that compiles to exactly them.
export type Op=Program['ops'][number]
const keys=['event','key','op','handle','speed','energy','rate','nearest','incoming','home','size','mode','power','interval',
  'count','spread','direction','range','after','near'] as const
export type Key=typeof keys[number]
type Value=string|number|boolean|undefined
const read=(op:Op,key:Key)=>(op as Partial<Record<Key,Value>>)[key]||undefined
// In on.tick the name is only a parameter of the function, so it never matters.
const plain=(op:Op)=>JSON.stringify(keys.map(key=>key==='handle'&&op.event==='tick'?null:
  (op as Partial<Record<Key,Value>>)[key]===0?0:read(op,key)??null))
const sameOps=(a:Op[],b:Op[])=>a.length===b.length&&a.every((op,i)=>plain(op)===plain(b[i]))
export const sameGroup=(a:Op,b:Op)=>a.event===b.event&&a.key===b.key

function command(op:Op,name:string){
  switch(op.op){
    case 'create':return `${name} = projectile.create({ speed: ${op.speed}, energy: ${op.energy} })`
    case 'dash':return `self.dash("${op.direction}", ${op.range})`
    case 'turn':{
      const target=op.home?'self':op.nearest===undefined?'input.cursor':`${name}.${op.incoming?'incoming':'nearest'}(${op.nearest})`
      return `${name}.turnToward(${target}, ${op.rate})`
    }
    case 'split':return `${name}.split(${op.count}, ${op.spread})`
    case 'field':return `${name}.field(${op.size}, "${op.mode}")`
    case 'shoot':return `${name}.shoot(${op.power}, ${op.interval})`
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
function handler(ops:Op[]){
  const {event,key,handle}=ops[0],tick=event==='tick'
  const args=(key?`"${key}", `:'')+(tick?handle:'()')
  // Each command keeps the variable it works with. A tick has one parameter for all.
  const lines=tick?body(ops,handle):ops.map(op=>command(op,op.handle))
  return `on.${event}(${args} => {\n${lines.map(l=>'  '+l).join('\n')}\n})`
}
export function print(ops:Op[]){
  const names=[...new Set(ops.filter(op=>op.event!=='tick'&&op.op!=='dash').map(op=>op.handle))]
  const parts=names.length?['let '+names.join(', ')]:[]
  for(let i=0;i<ops.length;){
    let end=i+1
    while(end<ops.length&&sameGroup(ops[end],ops[i]))end++
    parts.push(handler(ops.slice(i,end)))
    i=end
  }
  return parts.join('\n\n')
}

type Tree=Node & Record<string,unknown>
function walk(node:Tree,visit:(n:Tree)=>void){
  visit(node)
  for(const value of Object.values(node))for(const child of Array.isArray(value)?value:[value])
    if(child&&typeof child.type==='string'&&typeof child.start==='number')walk(child,visit)
}
type Cut={from:number,to:number,insert:string}
const patch=(source:string,cuts:Cut[])=>[...cuts].sort((a,b)=>b.from-a.from)
  .reduce((text,c)=>text.slice(0,c.from)+c.insert+text.slice(c.to),source)

// Small rewrites that may give the wanted commands. Some of them are wrong, so
// the caller compiles each one. Comments and names outside of the edit survive.
function* rewrites(source:string,old:Op[],next:Op[]):Generator<string>{
  const all:Tree[]=[]
  walk(parse(source,{ecmaVersion:2022,locations:true,sourceType:'module'}) as unknown as Tree,n=>all.push(n))
  const statements=all.filter(n=>n.type==='ExpressionStatement'||n.type==='IfStatement')
  const at=(op:Op)=>statements.filter(n=>n.loc!.start.line<=op.line&&n.loc!.end.line>=op.line)
  const text=(n:Node)=>source.slice(n.start,n.end)
  const attempt=(cuts:Cut[])=>patch(source,cuts)
  const tickNames=new Set(all.filter(n=>n.type==='ArrowFunctionExpression').flatMap(n=>(n.params as Tree[]).map(p=>String(p.name))))
  // An outer if may already hold a part of the condition.
  function* phrases(op:Op,column:number){
    for(const name of op.event==='tick'?tickNames:[op.handle])
      for(const form of [op,{...op,after:undefined},{...op,after:undefined,near:undefined}])
        yield body([form],name).join('\n'+' '.repeat(column))
  }
  const changed=next.map((op,i)=>i).filter(i=>!old[i]||plain(old[i])!==plain(next[i]))
  const first=changed[0]??next.length

  if(next.length===old.length&&changed.length===1){
    const was=old[first],now=next[first]
    const fields=keys.filter(key=>read(was,key)!==read(now,key))
    const value=read(was,fields[0])??0,wanted=read(now,fields[0])??0
    if(fields.length===1&&typeof value===typeof wanted&&typeof value!=='boolean'){
      for(const n of all)if(n.type==='Literal'&&n.value===value)
        yield attempt([{from:n.start,to:n.end,insert:JSON.stringify(wanted)}])
      if(typeof wanted==='number')for(const n of all)if(n.type==='Identifier')
        yield attempt([{from:n.start,to:n.end,insert:String(wanted)}])
    }
    for(const n of at(was))for(const insert of phrases(now,n.loc!.start.column))
      yield attempt([{from:n.start,to:n.end,insert}])
  }else if(next.length===old.length&&changed.length===2){
    for(const a of at(old[changed[0]]))for(const b of at(old[changed[1]]))if(a.end<=b.start)
      yield attempt([{from:a.start,to:a.end,insert:text(b)},{from:b.start,to:b.end,insert:text(a)}])
  }else if(next.length===old.length-1){
    for(const n of at(old[first])){
      let {start:from,end:to}=n
      const line=source.lastIndexOf('\n',from-1)+1,rest=/^[ \t]*(\n|$)/.exec(source.slice(to))
      if(!source.slice(line,from).trim()&&rest){from=line;to+=rest[0].length}
      // Do not leave two empty lines where a whole handler was.
      if(source.slice(0,from).endsWith('\n\n')&&(source[to]==='\n'||to===source.length))from--
      yield attempt([{from,to,insert:''}])
    }
  }else if(next.length===old.length+1){
    const op=next[first],cuts:Cut[]=[]
    if(op.op==='create'&&!old.some(o=>o.event!=='tick'&&o.handle===op.handle)){
      const last=all.filter(n=>n.type==='VariableDeclaration'&&n.kind==='let').at(-1)
      const end=(last?.declarations as Tree[]|undefined)?.at(-1)?.end
      cuts.push(end===undefined?{from:0,to:0,insert:'let '+op.handle+'\n\n'}:{from:end,to:end,insert:', '+op.handle})
    }
    const before=old[first-1]
    if(before&&sameGroup(before,op))for(const n of at(before)){
      const column=n.loc!.start.column
      for(const phrase of phrases(op,column))yield attempt([...cuts,{from:n.end,to:n.end,insert:'\n'+' '.repeat(column)+phrase}])
    }
    const end=source.trimEnd().length
    yield attempt([...cuts,{from:end,to:source.length,insert:'\n\n'+handler([op])}])
  }
}

// How many commands at the end are the same.
function tail(a:Op[],b:Op[]){
  let n=0
  while(n<a.length&&n<b.length&&plain(a[a.length-1-n])===plain(b[b.length-1-n]))n++
  return n
}
function gives(source:string,ops:Op[]){
  try{return sameOps(compile(source).ops,ops)}
  catch(e){
    if(!(e instanceof LabError))throw e
    return false
  }
}
// The author's own slider behind one number of a command, if there is one.
export function tunedBy(source:string,ops:Op[],index:number,key:Key){
  const value=read(ops[index],key)??0
  return paramsOf(source).find(p=>{
    if(p.value!==value)return false
    const other=p.min===value?p.max:p.min
    return gives(patch(source,[{from:p.from,to:p.to,insert:String(other)}]),ops.map((op,i)=>i===index?{...op,[key]:other} as Op:op))
  })
}

// Returns a reason when these commands cannot work together.
export function revise(source:string,next:Op[]):{source:string,whole:boolean}|string{
  const whole=next.length?print(next):''
  try{compile(whole)}
  catch(e){
    if(!(e instanceof LabError))throw e
    return e.message
  }
  const old=compile(source).ops
  if(sameOps(old,next))return {source,whole:false}
  // A launch leaves with its own commands. Take them out one by one, the last first.
  if(next.length<old.length-1){
    const last=old.length-1-tail(old,next)
    const less=old.filter((_,i)=>i!==last),step=revise(source,less)
    if(typeof step!=='string'&&!step.whole)return revise(step.source,next)
  }
  for(const text of rewrites(source,old,next))if(gives(text,next))return {source:text,whole:false}
  return {source:whole,whole:true}
}

export type Kind=Op['op']
// What may be added to an event. Hold repeats every step, so launches stay out of it.
export const offered=(event:Trigger):Kind[]=>event==='tick'?['turn','stop','burst','split','shoot','field']:
  event==='hold'?['turn','shoot','split','stop','burst','field']:
    ['create','dash','turn','split','stop','burst','field','shoot']
const fresh={
  create:{speed:300,energy:30},dash:{direction:'move',range:150},turn:{rate:180},split:{count:6,spread:60},
  stop:{},burst:{},field:{size:45,mode:'absorb'},shoot:{power:8,interval:700}
} as const
export function add(source:string,ops:Op[],kind:Kind,event:Trigger,key?:LabKey):Op[]|string{
  const made=ops.filter((op):op is Op & {op:'create'}=>op.op==='create')
  let handle='self'
  if(event==='tick')handle='p'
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
  const aim=event==='tick'&&kind==='turn'?{nearest:200,incoming:false}:{}
  const op={event,...(key&&{key}),line:1,op:kind,handle,...fresh[kind],...aim,...guard} as Op
  const last=ops.map(o=>sameGroup(o,op)).lastIndexOf(true)
  return last<0?[...ops,op]:[...ops.slice(0,last+1),op,...ops.slice(last+1)]
}
// Commands of a removed launch would have nothing to act on.
export function remove(ops:Op[],index:number){
  const gone=ops[index],rest=ops.filter((_,i)=>i!==index)
  if(gone.op!=='create'||rest.some(op=>op.op==='create'&&op.handle===gone.handle))return rest
  return rest.filter(op=>op.event==='tick'||op.handle!==gone.handle)
}
export function swap(ops:Op[],a:number,b:number){
  const next=[...ops]
  ;[next[a],next[b]]=[next[b],next[a]]
  return next
}
