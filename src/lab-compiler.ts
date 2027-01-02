import {parse,type Node,type Expression,type Statement} from 'acorn'
import {choices,kind} from './answers.ts'
import {dashDirections} from './abilities.ts'
import {checkOp,labKeys,LATE,limits,MAX_OPS,orphan,renames,VERSION,watched,type Program,type Trigger,type Guard,type LabKey} from './lab.ts'

type Context=Guard & {key?:LabKey}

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
const pellets = param(7, 3, 12)

on.press("LMB", () => {
  shot = projectile.create({
    speed: 300,
    energy: 35
  })
  shot.split(pellets, 60)
})`],
  ['Снайпер',`let bolt

on.press("LMB", () => {
  bolt = projectile.create({ speed: 900, energy: 50 })
})`],
  ['Мина',`let mine

on.press("LMB", () => {
  mine = projectile.create({
    speed: 300, energy: 45
  })
})

on.tick(p => {
  if (p.age >= 850) {
    p.stop()
    if (p.near(105)) p.burst()
  }
})`],
  ['Самонаведение',`let missile

on.press("LMB", () => {
  missile = projectile.create({
    speed: 210, energy: 50
  })
})

on.tick(p => {
  p.turnToward(p.nearest(185), 240)
})`],
  ['Залп по таймеру',`let shell
const delay = param(700, 300, 1200)

on.press("LMB", () => {
  shell = projectile.create({
    speed: 270, energy: 42
  })
})

on.tick(p => {
  if (p.age >= delay) p.split(7, 75)
})`],
  ['Дрон-стрелок',`let drone

on.press("LMB", () => {
  drone = projectile.create({
    speed: 250, energy: 75
  })
})

on.tick(p => {
  if (p.age >= 500) {
    p.stop()
    p.turnToward(p.nearest(280), 300)
    p.shoot(8, 700)
  }
})`],
  ['Перехватчик',`let guard

on.press("LMB", () => {
  guard = projectile.create({
    speed: 180, energy: 48
  })
  guard.field(45, "absorb")
})

on.tick(p => {
  p.turnToward(p.incoming(320), 540)
})`],
  ['Зеркальный щит',`let shield

on.press("LMB", () => {
  shield = projectile.create({
    speed: 80, energy: 60
  })
  shield.stop()
  shield.field(90, "reflect")
})`],
  ['Защитный барьер',`let barrier

on.press("LMB", () => {
  barrier = projectile.create({
    speed: 240, energy: 55
  })
  barrier.field(75, "absorb")
})

on.release("LMB", () => {
  barrier.stop()
})`],
  ['Бумеранг',`let blade
const out = param(600, 300, 1200)

on.press("LMB", () => {
  blade = projectile.create({
    speed: 300, energy: 32
  })
})

on.tick(p => {
  if (p.age >= out) p.turnToward(self, 200)
})`],
  ['Рикошет',`let ball
const bounces = param(4, 1, 5)

on.press("LMB", () => {
  ball = projectile.create({ speed: 620, energy: 32, bounces: bounces })
})`],
  ['Воронка',`let well

on.press("LMB", () => {
  well = projectile.create({ speed: 360, energy: 60 })
})

on.tick(p => {
  if (p.age >= 500) {
    p.stop()
    p.push(170, -170)
  }
  if (p.age >= 2200) p.burst()
})`],
  ['Клещи',`let left, right

on.press("LMB", () => {
  left = projectile.create({ speed: 300, energy: 18, angle: -70 })
  right = projectile.create({ speed: 300, energy: 18, angle: 70 })
})

on.tick(p => {
  if (p.age >= 200) p.turnToward(input.cursor, 200)
})`],
  ['Заморозка',`let ice, spear

on.press("LMB", () => {
  ice = projectile.create({ speed: 620, energy: 30 })
})

on.hit("LMB", p => {
  p.slow(50, 1500)
})

on.press("Space", () => {
  spear = projectile.create({ speed: 420, energy: 45 })
})`],
  ['Ядовитый шип',`let thorn
const dose = param(24, 8, 30)

on.press("LMB", () => {
  thorn = projectile.create({ speed: 420, energy: 34 })
})

on.tick(p => {
  p.turnToward(p.nearest(110), 300)
})

on.hit(p => {
  p.poison(dose)
})`],
  ['Кража энергии',`let leech

on.press("LMB", () => {
  leech = projectile.create({ speed: 540, energy: 30 })
})

on.hit(p => {
  p.drain(18)
})`],
  ['Насквозь',`let lance

on.press("LMB", () => {
  lance = projectile.create({ speed: 500, energy: 48 })
})

on.hit(p => {
  p.split(3, 40)
})`],
  ['Телепорт',`let pearl, shot
const power = param(28, 12, 50)

on.press("Space", () => {
  pearl = projectile.create({ speed: 420, energy: 8, bounces: 2 })
})

on.release("Space", () => {
  self.jump(pearl)
})

on.press("LMB", () => {
  shot = projectile.create({ speed: 620, energy: power })
})`],
  ['Налёт',`let home, charge, shot

on.press("Space", () => {
  home = projectile.create({ speed: 80, energy: 3 })
  home.stop()
  self.dash("aim", 160)
})

on.press("LMB", () => {
  shot = projectile.create({ speed: 820, energy: 20 })
})

on.release("Space", () => {
  charge = projectile.create({ speed: 80, energy: 16 })
  charge.burst()
  self.jump(home)
})`],
  ['Косой дубль',`let first, wing, second

on.press("LMB", () => {
  first = projectile.create({ speed: 370, energy: 22 })
  wing = projectile.create({ speed: 480, energy: 3, angle: -75 })
})

on.release("LMB", () => {
  self.jump(wing)
  second = projectile.create({ speed: 650, energy: 22 })
})`],
  ['Мина по кнопке',`let mine, shot

on.press("Space", () => {
  // Второе нажатие взрывает мину.
  if (mine.alive) mine.burst()
  else {
    mine = projectile.create({ speed: 80, energy: 40 })
    mine.stop()
  }
})

on.press("LMB", () => {
  shot = projectile.create({ speed: 620, energy: 22 })
})`],
  ['Метка возврата',`let mark, shot

on.press("Space", () => {
  // Второе нажатие возвращает к метке.
  if (mark.alive) self.jump(mark)
  else {
    mark = projectile.create({ speed: 80, energy: 3 })
    mark.stop()
  }
})

on.press("LMB", () => {
  shot = projectile.create({ speed: 620, energy: 24 })
})`],
  ['Выстрел из засады',`let ball

on.press("LMB", () => {
  // Оставь шар, отойди и нажми ещё раз.
  if (ball.alive) ball.launch(800)
  else {
    ball = projectile.create({ speed: 80, energy: 42 })
    ball.stop()
  }
})`],
  ['Автомат',`let shot
const power = param(12, 6, 30)

on.press("LMB", () => {
  shot = projectile.create({ speed: 800, energy: power })
})

on.hold("LMB", () => {
  // Чем ближе цель, тем чаще выстрелы.
  if (!shot.alive) shot = projectile.create({ speed: 800, energy: power })
})`],
  ['Рывок и мина',`let mine, shot

on.press("Space", () => {
  mine = projectile.create({speed: 80, energy: 35})
  mine.stop()
  self.dash("move", 160)
})

on.tick("Space", p => {
  if (p.near(105)) p.burst()
})

on.press("LMB", () => {
  shot = projectile.create({speed: 540, energy: 22})
})`],
  ['Веер из рывка',`let shot

on.release("Space", () => {
  self.dash("aim", 150)
  shot = projectile.create({
    speed: 300, energy: 40
  })
  shot.split(5, 48)
})`],
  ['Ракета и отскок',starter+`

on.press("Space", () => {
  self.dash("back", 140)
})`],
  ['Заряженный выстрел',`let ball
const rate = param(60, 5, 80)

on.press("LMB", () => {
  ball = projectile.create({ speed: 80, energy: 20 })
  ball.stop()
})

on.hold("LMB", () => {
  // Держись рядом, пока шар растёт.
  ball.charge(rate)
})

on.release("LMB", () => {
  // Целься от шара. Через 4 секунды он исчезнет.
  ball.launch(800)
})`],
  ['Подпитка щита',`let shield, bolt

on.press("Space", () => {
  shield = projectile.create({ speed: 80, energy: 45 })
  shield.stop()
  shield.field(90, "reflect")
})

on.hold("Space", () => {
  // Держи Space, чтобы восполнять потери от отражений.
  shield.charge(40)
})

on.press("LMB", () => {
  bolt = projectile.create({ speed: 720, energy: 24 })
})`],
  ['Три кнопки',`let shot, shield

on.press("LMB", () => {
  shot = projectile.create({ speed: 620, energy: 24 })
})

on.press("Space", () => {
  self.dash("move", 150)
})

on.press("E", () => {
  // Выручит, пока рывок заряжается.
  shield = projectile.create({ speed: 80, energy: 40 })
  shield.stop()
  shield.field(80, "reflect")
})`],
  ['Ледяной налёт',`let ice, blast

on.press("E", () => {
  // Сначала замедли врага.
  ice = projectile.create({ speed: 620, energy: 18 })
})

on.hit("E", p => {
  p.slow(50, 1500)
})

on.press("Space", () => {
  // Потом догони рывком.
  self.dash("aim", 170)
})

on.press("LMB", () => {
  // И стреляй в упор.
  blast = projectile.create({ speed: 300, energy: 35 })
  blast.split(7, 36)
})`],
  ['Капкан',`let mine, shot

on.press("Space", () => {
  // Первое нажатие ставит мину, второе взрывает.
  if (mine.alive) mine.burst()
  else {
    mine = projectile.create({ speed: 80, energy: 45 })
    mine.stop()
  }
})

on.hold("E", () => {
  // Держи E, и мина потянет врагов к себе.
  mine.push(200, -170)
})

on.press("LMB", () => {
  shot = projectile.create({ speed: 620, energy: 20 })
})`]
]

export {answers} from './answers.ts'
export {kind}
const five=['Мина','Узкий веер','Самонаведение','Дрон-стрелок','Заморозка']
// Everything between 25 and 55 percent in the duels of the Lab. Stronger programs come
// only as answers, weaker ones would be no opponents.
const openers=[...five,'Подпитка щита','Рывок и мина','Ракета и отскок','Заряженный выстрел','Залп по таймеру','Управляемая ракета','Защитный барьер']
// Five openers of different kinds, so every battle has another company.
export function lineup(random=Math.random){
  const names=[...openers],sort=(name:string)=>kind(compile(samples.find(([n])=>n===name)![1]))
  for(let i=names.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1))
    ;[names[i],names[j]]=[names[j],names[i]]
  }
  const kinds=names.map(sort)
  return names.filter((_,i)=>kinds.indexOf(kinds[i])===i).slice(0,5)
}
export function rivals(first=five){
  return [...new Set([...first,...Object.values(choices).flat()])].map(name=>{
    const [,source]=samples.find(([label])=>label===name)!
    return {name,program:compile(source)}
  })
}

// With programs of his own the author meets one of them. It takes the first place, next
// to the player, and the opener it replaces can still come as an answer.
export function company(own:{name:string,source:string}[],random=Math.random){
  const pool=rivals(lineup(random)),mine=own.flatMap(({name,source})=>{
    try{return [{name:name+OWN,program:compile(source),source}]}catch{return []}
  })
  if(!mine.length)return pool
  const [first,...rest]=pool
  return [mine[Math.floor(random()*mine.length)],...rest,first]
}
// Keeps the name apart from every bundled one.
export const OWN=' (ваша)'

export class LabError extends Error{
  line:number
  constructor(line:number,message:string){
    super(message)
    this.line=line
  }
}
// A whole number may have a minus in front of it.
const literal=(e:Node):number=>{
  const {type,operator,argument,value}=e as Node & {operator?:string,argument?:Node,value?:unknown}
  return type==='Literal'&&typeof value==='number'?value:type==='UnaryExpression'&&operator==='-'&&argument!.type==='Literal'?-literal(argument!):NaN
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

// A number the author lets others tune. from and to locate its value in the text.
export type Param={name:string,value:number,min:number,max:number,line:number,from:number,to:number}
export const MAX_PARAMS=6

export function compile(source:string):Program{
  const params:Param[]=[],program=build(source,params)
  // Each command checks its own number against a plain interval. If both ends
  // of a range are valid, so is every whole number between them.
  for(const p of params)for(const value of [p.min,p.max]){
    try{build(source,[],{[p.name]:value})}
    catch(e){
      if(!(e instanceof LabError))throw e
      throw new LabError(p.line,'При '+p.name+' = '+value+' строка '+e.line+' не работает. '+e.message)
    }
  }
  return program
}
export function paramsOf(source:string){
  const params:Param[]=[]
  build(source,params)
  return params
}

// Parse a small allowlist of JS syntax. No source or AST is evaluated by the game.
function build(source:string,params:Param[],values:Record<string,number>={}):Program{
  if(source.length>8192)throw new LabError(1,'Программа длиннее 8192 символов')
  let tree
  try{tree=parse(source,{ecmaVersion:2022,locations:true,sourceType:'module'})}
  catch(e){
    const err=e as SyntaxError & {loc?:{line:number,column:number}}
    throw new LabError(err.loc?.line??1,err.loc?'Проверьте синтаксис около столбца '+(err.loc.column+1):'Слишком сложная запись')
  }
  const ops:Program['ops']=[],handles=new Set<string>(),constants=new Map<string,number>()
  function number(e:Expression):number{
    if(!Number.isNaN(literal(e)))return literal(e)
    if(e.type==='UnaryExpression'&&e.operator==='-'&&e.argument.type==='Identifier')return -number(e.argument)
    if(e.type==='Identifier'&&constants.has(e.name))return constants.get(e.name)!
    return fail(e,'Укажите число или числовую константу')
  }
  function tunable(name:string,e:Expression){
    if(e.type!=='CallExpression')return number(e)
    const nums=e.arguments.map(literal)
    if(e.callee.type!=='Identifier'||e.callee.name!=='param'||nums.length!==3||!nums.every(Number.isInteger))
      return fail(e,'Ожидается param(значение, минимум, максимум) из целых чисел')
    const [value,min,max]=nums
    if(min>=max||value<min||value>max)return fail(e,'Значение должно лежать между минимумом и максимумом')
    if(params.length>=MAX_PARAMS)return fail(e,'Максимум '+MAX_PARAMS+' настроек')
    params.push({name,value,min,max,line:line(e),from:e.arguments[0].start,to:e.arguments[0].end})
    return values[name]??value
  }
  const hits=['slow','poison','drain']
  function action(event:Trigger,e:Expression,param?:string):Program['ops'][number]{
    if(e.type==='AssignmentExpression'&&e.operator==='='&&e.left.type==='Identifier'){
      if(param)return fail(e,'В on.'+event+' нельзя создавать снаряды')
      const handle=e.left.name
      if(!handles.has(handle))return fail(e,'Сначала объявите let '+handle)
      const {object,method,args}=call(e.right)
      const options=args[0]
      if(object!=='projectile'||method!=='create'||args.length!==1||options.type!=='ObjectExpression')
        return fail(e,'Ожидается projectile.create({ speed, energy }) и по желанию angle, bounces')
      const values=new Map<string,number>()
      for(const p of options.properties){
        if(p.type!=='Property'||p.kind!=='init'||p.computed||p.key.type!=='Identifier'||
          !['speed','energy','angle','bounces'].includes(p.key.name)||values.has(p.key.name))
          return fail(p,'Укажите speed, energy и, если нужно, angle и bounces по одному разу')
        const key=p.key.name as 'speed'|'energy'|'angle'|'bounces'
        const value=number(p.value),[min,max]=limits[key]
        if(!Number.isInteger(value)||value<min||value>max)return fail(p,key+' — целое число от '+min+' до '+max)
        values.set(key,value)
      }
      if(!values.has('speed')||!values.has('energy'))return fail(options,'Нужны оба параметра speed и energy')
      return {event,line:line(e),op:'create',handle,speed:values.get('speed')!,energy:values.get('energy')!,
        ...(values.has('angle')&&{angle:values.get('angle')!}),...(values.has('bounces')&&{bounces:values.get('bounces')!})}
    }
    const {object:handle,method,args}=call(e)
    if(handle==='self'){
      const goal=args[0]
      if(method==='jump'&&args.length===1&&goal.type==='Identifier'&&handles.has(goal.name))
        return {event,line:line(e),op:'jump',handle:goal.name}
      const requested=args[0]?.type==='Literal'?args[0].value:null
      const direction=dashDirections.find(d=>d===requested)
      if(method!=='dash'||args.length!==2||!direction)
        return fail(e,'Используйте self.dash("move", 160) или self.jump(снаряд). Направления рывка — move, aim, back, left, right')
      return {event,line:line(e),op:'dash',handle,direction,range:number(args[1])}
    }
    if(param?handle!==param:!handles.has(handle))
      return fail(e,param?'Вызовите метод у '+param:'Вызовите метод у объявленного снаряда')
    if(method==='turnToward'&&args.length===2){
      const turn={event,line:line(e),op:'turn' as const,handle,rate:number(args[1])}
      if(member(args[0]).join('.')==='input.cursor')return turn
      if(args[0].type==='Identifier'&&args[0].name==='self')return {...turn,home:true}
      const target=args[0].type==='CallExpression'?call(args[0]):{object:'',method:'',args:[]}
      if(target.object===handle&&['nearest','incoming'].includes(target.method)&&target.args.length===1)
        return {...turn,nearest:number(target.args[0]),incoming:target.method==='incoming'}
      return fail(e,'Цель — input.cursor, self, nearest(радиус) или incoming(радиус)')
    }
    if(method==='charge'||method==='launch'){
      if(args.length!==1)return fail(e,method==='charge'?'Укажите темп зарядки, например charge(60)':'Укажите скорость, например launch(800)')
      return method==='charge'?{event,line:line(e),op:method,handle,rate:number(args[0])}:
        {event,line:line(e),op:method,handle,speed:number(args[0])}
    }
    if(method==='shoot'&&args.length===2)
      return {event,line:line(e),op:'shoot',handle,power:number(args[0]),interval:number(args[1])}
    if(method==='push'&&args.length===2)
      return {event,line:line(e),op:'push',handle,reach:number(args[0]),force:number(args[1])}
    if(method==='field'&&args.length===2){
      const mode=args[1].type==='Literal'?args[1].value:null
      if(mode!=='absorb'&&mode!=='reflect')return fail(args[1],'Режим поля — "absorb" или "reflect"')
      return {event,line:line(e),op:'field',handle,size:number(args[0]),mode}
    }
    if(method==='slow'&&args.length===2)
      return {event,line:line(e),op:'slow',handle,percent:number(args[0]),time:number(args[1])}
    if((method==='poison'||method==='drain')&&args.length===1)
      return {event,line:line(e),op:method,handle,amount:number(args[0])}
    if((method==='stop'||method==='burst')&&!args.length)return {event,line:line(e),op:method,handle}
    if(method==='split'&&args.length===2)
      return {event,line:line(e),op:'split',handle,count:number(args[0]),spread:number(args[1])}
    return fail(e,event==='hit'||hits.includes(method)?'В on.hit доступны slow(проценты, мс), poison(энергия), drain(энергия), split и burst':
      'Доступны turnToward, split, stop, burst, field, shoot и push.'+(event==='tick'?'':' По вводу ещё launch, в on.hold — charge.')+' Проверьте аргументы.')
  }
  function emit(e:Expression,event:Trigger,param:string|undefined,guard:Context){
    if(ops.length>=MAX_OPS)return fail(e,'Максимум '+MAX_OPS+' команд')
    const op={...action(event,e,param),...guard},issue=checkOp(op)
    if(issue)return fail(e,issue)
    ops.push(op)
  }
  function statements(body:Statement[],event:Trigger,param:string|undefined,guard:Context){
    for(const stmt of body){
      if(stmt.type==='EmptyStatement')continue
      if(stmt.type==='ExpressionStatement'){emit(stmt.expression,event,param,guard);continue}
      if(stmt.type!=='IfStatement')return fail(stmt,'Используйте команды API и условия if')
      const {test,consequent,alternate}=stmt
      const inner=(s:Statement)=>s.type==='BlockStatement'?s.body:[s]
      if(!param){
        const not=test.type==='UnaryExpression'&&test.operator==='!',[name,field]=member(not?test.argument:test)
        if(field!=='alive'||!handles.has(name))return fail(test,'Ожидается снаряд.alive или !снаряд.alive')
        if(watched(guard)!==undefined)return fail(stmt,'Условия alive нельзя вкладывать друг в друга')
        if(ops.some(op=>op.event===event&&op.key===guard.key&&renames(op,name)))return fail(test,LATE)
        const yes={...guard,alive:name},no={...guard,gone:name}
        statements(inner(consequent),event,param,not?no:yes)
        if(alternate)statements(inner(alternate),event,param,not?yes:no)
        continue
      }
      if(alternate)return fail(alternate,'В on.tick и on.hit условия без else')
      const next={...guard}
      if(test.type==='BinaryExpression'&&test.operator==='>='&&test.left.type!=='PrivateIdentifier'&&
        member(test.left).join('.')===param+'.age'&&guard.after===undefined&&guard.near===undefined){
        next.after=number(test.right)
      }else if(test.type==='CallExpression'&&guard.near===undefined){
        const {object,method,args}=call(test)
        if(object!==param||method!=='near'||args.length!==1)return fail(test,'Ожидается '+param+'.near(радиус)')
        next.near=number(args[0])
      }else return fail(test,'Доступны '+param+'.age >= миллисекунды и '+param+'.near(радиус)')
      const children=inner(consequent)
      if(next.near!==undefined&&children.length!==1)return fail(consequent,'Для проверки near укажите одно действие')
      statements(children,event,param,next)
    }
  }
  for(const node of tree.body){
    if(node.type==='EmptyStatement')continue
    if(node.type==='VariableDeclaration'){
      for(const d of node.declarations){
        if(d.id.type!=='Identifier'||d.id.name.length>32||['self','input','on','projectile'].includes(d.id.name))
          return fail(d,'Выберите свободное имя до 32 символов')
        if(node.kind==='const'&&d.init)constants.set(d.id.name,tunable(d.id.name,d.init))
        else if(node.kind==='let'&&!d.init)handles.add(d.id.name)
        else return fail(d,'Используйте let для снаряда или const для числа')
      }
      continue
    }
    if(node.type!=='ExpressionStatement')return fail(node,'Объявите переменную или обработчик on')
    const {object,method,args}=call(node.expression)
    if(object!=='on'||!['press','hold','release','tick','hit'].includes(method))
      return fail(node,'Доступны on.press, on.hold, on.release, on.tick и on.hit')
    const own=method==='tick'||method==='hit',fn=args.at(-1)
    if(fn?.type!=='ArrowFunctionExpression'||fn.async)return fail(node,'Ожидается стрелочная функция')
    const context:Context={}
    if(!own||args.length!==1){
      const requested=args[0].type==='Literal'?args[0].value:null,key=labKeys.find(k=>k===requested)
      if(args.length!==2||!key)return fail(node,'Укажите клавишу "LMB", "Space" или "E"')
      context.key=key
    }
    let param:string|undefined
    if(own){
      const p=fn.params[0]
      if(fn.params.length!==1||p.type!=='Identifier'||p.name.length>32||
        ['self','input','on','projectile'].includes(p.name)||constants.has(p.name))
        return fail(node,'Формат обработчика — on.'+method+'(p => { … })')
      param=p.name
    }else if(fn.params.length){
      return fail(node,'Формат обработчика — on.'+method+'("LMB", () => { … })')
    }
    if(fn.body.type==='BlockStatement')statements(fn.body.body,method as Trigger,param,context)
    else emit(fn.body,method as Trigger,param,context)
  }
  if(!ops.some(op=>op.op==='create'||op.op==='dash'))throw new LabError(1,'Добавьте projectile.create или self.dash')
  const lost=orphan(ops)
  if(lost)throw new LabError(lost.line,lost.reason)
  return {version:VERSION,ops}
}
