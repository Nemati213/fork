import {parse,type Node,type Expression} from 'acorn'
import {checkOp,limits,MAX_OPS,type Program,type Trigger} from './lab.ts'

export const starter=`let rocket

on.press("LMB", () => {
  rocket = projectile.create({
    speed: 220,
    energy: 40
  })
})

on.hold("LMB", () => {
  rocket.turnToward(input.cursor, 180)
})

on.release("LMB", () => {
  rocket.split(8, 360)
})`

export const samples=[
  ['Управляемая ракета',starter],
  ['Узкий веер',starter.replace('220','310').replace('8, 360','5, 48')],
  ['Дробовик',`let shot
const pellets = 7

on.press("LMB", () => {
  shot = projectile.create({
    speed: 300,
    energy: 35
  })
  shot.split(pellets, 60)
})`]
]

export class LabError extends Error{
  line:number
  constructor(line:number,message:string){
    super(message)
    this.line=line
  }
}
function line(node:Node){return node.loc!.start.line}
function fail(node:Node,message:string):never{throw new LabError(line(node),message)}
function member(expr:Expression){
  return expr.type==='MemberExpression'&&!expr.computed&&!expr.optional&&
    expr.object.type==='Identifier'&&expr.property.type==='Identifier'
    ?[expr.object.name,expr.property.name]:[]
}
function call(expr:Expression){
  if(expr.type!=='CallExpression'||expr.optional||expr.callee.type==='Super')
    return fail(expr,'Ожидается вызов метода API')
  const [object,method]=member(expr.callee)
  const args=expr.arguments.map(a=>a.type==='SpreadElement'?fail(a,'Передайте аргументы по отдельности'):a)
  return {object,method,args}
}

// Parse a small allowlist of JS syntax. No source or AST is evaluated by the game.
export function compile(source:string):Program{
  if(source.length>8192)throw new LabError(1,'Программа длиннее 8192 символов')
  let tree
  try{tree=parse(source,{ecmaVersion:2022,locations:true,sourceType:'module'})}
  catch(e){
    const err=e as SyntaxError & {loc?:{line:number,column:number}}
    throw new LabError(err.loc?.line??1,err.loc?'Проверьте синтаксис около столбца '+(err.loc.column+1):'Слишком сложная запись')
  }
  const ops:Program['ops']=[],handles=new Set<string>(),constants=new Map<string,number>()
  function number(e:Expression){
    if(e.type==='Literal'&&typeof e.value==='number')return e.value
    if(e.type==='Identifier'&&constants.has(e.name))return constants.get(e.name)!
    return fail(e,'Укажите число или числовую константу')
  }
  function action(event:Trigger,e:Expression):Program['ops'][number]{
    if(e.type==='AssignmentExpression'&&e.operator==='='&&e.left.type==='Identifier'){
      const handle=e.left.name
      if(!handles.has(handle))return fail(e,'Сначала объявите let '+handle)
      const {object,method,args}=call(e.right)
      const options=args[0]
      if(object!=='projectile'||method!=='create'||args.length!==1||options.type!=='ObjectExpression')
        return fail(e,'Ожидается projectile.create({ speed, energy })')
      const values=new Map<string,number>()
      for(const p of options.properties){
        if(p.type!=='Property'||p.kind!=='init'||p.computed||p.key.type!=='Identifier'||
          !['speed','energy'].includes(p.key.name)||values.has(p.key.name))
          return fail(p,'Укажите speed и energy по одному разу')
        const key=p.key.name as 'speed'|'energy'
        const value=number(p.value),[min,max]=limits[key]
        if(!Number.isInteger(value)||value<min||value>max)return fail(p,key+' — целое число от '+min+' до '+max)
        values.set(key,value)
      }
      if(values.size!==2)return fail(options,'Нужны оба параметра speed и energy')
      return {event,line:line(e),op:'create',handle,speed:values.get('speed')!,energy:values.get('energy')!}
    }
    const {object:handle,method,args}=call(e)
    if(!handles.has(handle))return fail(e,'Вызовите метод у объявленного снаряда')
    if(method==='turnToward'&&args.length===2&&member(args[0]).join('.')==='input.cursor')
      return {event,line:line(e),op:'turn',handle,rate:number(args[1])}
    if(method==='split'&&args.length===2)
      return {event,line:line(e),op:'split',handle,count:number(args[0]),spread:number(args[1])}
    return fail(e,'Доступны turnToward(input.cursor, скорость) и split(число, угол)')
  }
  for(const node of tree.body){
    if(node.type==='EmptyStatement')continue
    if(node.type==='VariableDeclaration'){
      for(const d of node.declarations){
        if(d.id.type!=='Identifier'||d.id.name.length>32||['input','on','projectile'].includes(d.id.name))
          return fail(d,'Выберите свободное имя до 32 символов')
        if(node.kind==='const'&&d.init)constants.set(d.id.name,number(d.init))
        else if(node.kind==='let'&&!d.init)handles.add(d.id.name)
        else return fail(d,'Используйте let для снаряда или const для числа')
      }
      continue
    }
    if(node.type!=='ExpressionStatement')return fail(node,'Объявите переменную или обработчик on')
    const {object,method,args}=call(node.expression)
    if(object!=='on'||!['press','hold','release'].includes(method))
      return fail(node,'Доступны on.press, on.hold и on.release')
    const [key,fn]=args
    if(args.length!==2||key.type!=='Literal'||key.value!=='LMB'||fn.type!=='ArrowFunctionExpression'||fn.async||fn.params.length)
      return fail(node,'Формат обработчика — on.'+method+'("LMB", () => { … })')
    const body=fn.body.type==='BlockStatement'?fn.body.body.filter(s=>s.type!=='EmptyStatement').map(s=>
      s.type==='ExpressionStatement'?s.expression:fail(s,'Внутри события разрешены только команды API')):[fn.body]
    for(const e of body){
      if(ops.length>=MAX_OPS)return fail(e,'Максимум '+MAX_OPS+' команд')
      const op=action(method as Trigger,e),issue=checkOp(op)
      if(issue)return fail(e,issue)
      ops.push(op)
    }
  }
  if(!ops.some(op=>op.op==='create'))throw new LabError(1,'Добавьте создание снаряда через projectile.create')
  for(const op of ops)if(!ops.some(c=>c.op==='create'&&c.handle===op.handle))
    throw new LabError(op.line,'Нет создания снаряда '+op.handle)
  return {version:1,ops}
}
