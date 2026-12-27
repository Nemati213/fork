import {HZ,SPLIT_AT,bearing,divide,price,type Kit} from './abilities.ts'
import {BOUNCE_COST,MAX_OPS,limits} from './lab.ts'

// A kit from the workshop as a Lab program: the way from sliders to code. Lab has other
// limits, so this is a close relative and not a copy. Everything lost is named in a comment.
const ms=(steps:number)=>Math.ceil(steps*1000/HZ)
export function kitCode(k:Kit){
  const lost=['Перезарядки в Lab нет, частоту выстрелов ограничивает энергия.'],code:string[]=[],names:string[]=[]
  const n=k.count,fast=limits.speed[1]
  const speed=Math.min(fast,k.speed*HZ)
  if(k.speed*HZ>fast)lost.push('Скорость в Lab до '+fast+', у сборки '+k.speed*HZ+'.')
  if(k.delays.length>1)lost.push('Волны собраны в один залп: по таймеру запускать снаряды нельзя.')
  if(k.curve)lost.push('Постоянного поворота в Lab нет, есть turnToward.')
  if(k.radius!==8)lost.push('Размер снаряда в Lab не меняется.')
  if(k.layout==='row'&&n>1)lost.push('Параллельные стволы заменены узким веером.')
  const angle=(j:number)=>k.layout==='row'?Math.round((j-(n-1)/2)*4):Math.round(bearing(k,j))
  // Every round pays for its own bounces here, a kit pays once.
  const way=k.direction==='stay'?0:price(k.range)
  const bounces=(spare:number)=>k.bounce?Math.min(2,Math.floor((spare-k.power)/(n*BOUNCE_COST))):0
  if(k.bounce&&bounces(k.action==='copy'?100-way:100)<2)lost.push('На все отскоки не хватает энергии: каждый стоит '+BOUNCE_COST+' за снаряд.')
  const create=(name:string,energy:number,turn:number,more='')=>{
    names.push(name)
    return '  '+name+' = projectile.create({ speed: speed, energy: '+energy+(turn?', angle: '+turn:'')+more+' })'
  }
  const volley=(prefix:string,spare:number)=>Array.from({length:n},(_,j)=>
    create(prefix+(n>1?j+1:''),divide(k.power,n,j),angle(j),bounces(spare)?', bounces: '+bounces(spare):''))
  // One round and its fragments take fewer commands, but fragments are slower.
  const [low,high]=[Math.min(...k.angles),Math.max(...k.angles)],own=k.layout==='manual'
  const fan=(name:string)=>[create(name,k.power,own?Math.round((low+high)/2):0),'  '+name+'.split('+n+', '+
    (k.layout==='ring'?360:k.layout==='row'?4*(n-1):own?high-low:k.spread)+')']

  code.push('on.press("LMB", () => {',...volley('shot',100),'})')
  const least=Math.floor(k.power/n),dash=k.direction==='stay'?[]:['  self.dash("'+k.direction+'", '+k.range+')']
  const skill=dash.length+{off:0,pulse:3,copy:2,orbit:5}[k.action]
  const blast=k.blast&&least>4&&n+Number(k.split)+1+skill<=MAX_OPS
  const effect=(key:string)=>{
    if(k.split)code.push('','on.tick("'+key+'", p => {','  if (p.age >= '+ms(SPLIT_AT)+') p.split(2, 28)','})')
    if(blast)code.push('','on.hit("'+key+'", p => p.burst())')
  }
  effect('LMB')
  if(k.blast&&!blast)lost.push(least>4?'На взрыв не хватило команд, их не больше '+MAX_OPS+'.':'Для взрыва снаряду нужно 5 энергии, у этих меньше.')
  if(blast)lost.push('Взрыв стоит снаряду 4 энергии и срабатывает от попадания, у стены его нет.')
  if(blast&&k.split)lost.push('Взрывается только целый снаряд, осколки обычные.')
  if(k.split)lost.push('Осколки летят со скоростью 540'+(k.bounce?' и не отскакивают.':'.'))

  const act:string[]=[],after:string[]=[]
  let whole=false
  if(k.action==='pulse'){
    // Stopping takes one energy of the round.
    act.push(create('pulse',k.force+Number(k.wait>0&&k.force+way<100),0))
    if(k.wait){
      if(k.origin==='end')lost.push('Импульс ждёт там, где запущен, и не идёт за героем.')
      act.push('  pulse.stop()')
      after.push('','on.tick("Space", p => {','  if (p.age >= '+ms(k.wait)+') p.split(8, 360)','})')
    }else act.push('  pulse.split(8, 360)')
  }else if(k.action==='copy'){
    if(k.wait)lost.push('Эхо стреляет сразу, без задержки.')
    // Sixteen commands have to hold both volleys.
    whole=n===1||2*n+dash.length+2*Number(k.split)+2*Number(blast)<=MAX_OPS
    if(!whole)lost.push('Эхо собрано из осколков'+(own?', промежутки между ними равные':'')+(k.bounce||k.split||k.blast?', без эффектов снаряда.':'.'))
    act.push(...whole?volley('echo',100-way):fan('echo'))
  }else if(k.action==='orbit'){
    const energy=Math.floor(k.force/2)
    act.push(create('left',energy,-90),create('right',energy,90))
    after.push('','on.tick("Space", p => {','  if (p.age >= 70) {','    p.stop()','    p.turnToward(input.cursor, 720)','  }',
      '  if (p.age >= '+Math.max(70,ms(k.wait))+') p.shoot('+Math.max(1,Math.floor((energy-4)/3)-1)+', 233)','})')
    lost.push('Дроны стоят на месте, пока хватает энергии, и целятся за курсором.')
  }
  const space=k.origin==='start'?[...act,...dash]:[...dash,...act]
  if(space.length)code.push('','on.press("Space", () => {',...space,'})',...after)
  if(whole)effect('Space')
  // A line break in a name would end the comment.
  return ['// Сборка «'+k.name.replace(/\s+/g,' ')+'»',...lost.map(s=>'// '+s),'let '+names.join(', '),
    'const speed = param('+speed+', '+Math.min(300,speed)+', '+fast+')','',...code].join('\n')
}
