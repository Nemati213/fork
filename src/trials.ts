import {HZ,idle,type Input} from './abilities.ts'
import {angle,distance,type Point} from './map.ts'
import {labStarts,type Program} from './lab.ts'
import {createLab,step,type World} from './world.ts'

// Short goals for Lab programs. A trial only places heroes and watches the ordinary
// world, so any program that reaches the goal is a solution. The marks for commands
// and energy are a reason to solve it once more in another way.
// seen holds the places of the hero's rounds one step ago.
type Run={ticks:number,quiet:number,last:Map<number,number>,hits:number[],seen:Point[]}
export type Trial={
  id:string,name:string,goal:string,hint:string,total:number,unit:string,
  // Show the best progress and not the present one.
  best?:boolean,
  // Heroes 1 to 3. bot is the one that is not a target.
  start:Point,foes:Record<number,Point>,bot?:number,
  // The hero stays where he is. A dash ends the attempt.
  still?:boolean,
  // Nothing moves or shoots before the first press.
  waits?:boolean,armed?:boolean,ring?:Point&{r:number},
  act?:(w:World,run:Run)=>Record<number,Input>,
  check:(w:World,run:Run)=>number|string
}
// Drops of poison are not hits. Only the hero attacks here.
const struck=(w:World)=>w.effects.filter(e=>e.kind==='hit'&&e.id&&(e.amount??0)>(e.poison??0)).map(e=>e.id)
const together=(steps:number)=>(w:World,{last,ticks}:Run)=>{
  for(const id of struck(w))last.set(id,ticks)
  return [...last.values()].filter(t=>ticks-t<=steps).length
}
const seconds=({ticks}:Run)=>ticks/HZ
const walk=(from:Point,to:Point,speed:number):Input=>{
  const a=angle(from,to),pace=Math.min(speed,distance(from,to)/5)
  return {...idle,x:pace*Math.cos(a),y:pace*Math.sin(a),aim:a}
}
const home={x:-145,y:40},BUDGET=90
export const trials:Trial[]=[
  {id:'corner',name:'За угол',goal:'Попадите в мишень за стеной, не сходя с места.',
    hint:'Снаряд может поворачивать на лету: on.hold и turnToward(input.cursor, 180). Ещё он умеет отскакивать, bounces.',
    total:1,unit:'',start:{x:140,y:-12},still:true,foes:{1:{x:585,y:-12}},check:w=>struck(w).length},
  {id:'volley',name:'Залп',goal:'Попадите в три мишени одновременно, с разницей не больше 0,2 с.',
    hint:'Одно нажатие может запустить несколько снарядов, у каждого свой angle. Или один снаряд делится командой split.',
    total:3,unit:'из 3',best:true,start:home,still:true,foes:{1:{x:112,y:4},2:{x:99,y:129},3:{x:29,y:233}},
    act:()=>({2:idle}),check:together(12)},
  {id:'fire',name:'Под огнём',goal:'Стойте на месте 12 секунд и не дайте себя задеть.',
    hint:'field(90, "reflect") отражает выстрелы, "absorb" поглощает. Щит тратит свою энергию, его придётся обновлять.',
    total:12,unit:'с из 12',start:home,still:true,waits:true,armed:true,bot:2,foes:{2:{x:100,y:150}},
    check:(w,run)=>w.heroes[0].hp<100?'Вас задело':seconds(run)},
  {id:'behind',name:'Сзади',goal:'Попадите в мишень с обратной стороны, не сходя с места.',
    hint:'Второе нажатие может развернуть снаряд: if (ball.alive) ball.launch(800), else — запуск. Ещё подойдут поворот на лету и отскок.',
    total:1,unit:'',start:home,still:true,foes:{1:{x:110,y:40}},
    check:(w,run)=>{
      const {p}=w.heroes[1],{x,y}=home,hit=struck(w).includes(1)
      // The round that struck is gone. One that waits behind the target does not count.
      const gone=run.seen.filter(q=>!w.shots.some(s=>s.prev&&distance(s.prev,q)<.01)).sort((a,b)=>distance(a,p)-distance(b,p))[0]
      run.seen=w.shots.filter(s=>!s.owner).map(s=>s.p)
      return Number(hit&&!!gone&&Math.cos(angle(p,gone)-angle({x,y},p))>.5)
    }},
  {id:'pull',name:'Ко мне',goal:'Затащите мишень в круг, не сходя с места.',
    hint:'push с силой меньше нуля тянет к снаряду. Остановите снаряд в круге командой stop.',
    total:1,unit:'',start:home,still:true,foes:{1:{x:170,y:40}},ring:{x:0,y:40,r:42},
    check:w=>{
      const {p,dead}=w.heroes[1]
      return Number(!dead&&distance(p,w.ring!)<=w.ring!.r)
    }},
  {id:'ambush',name:'Засада',goal:'Бот выбегает из-за стены, только если 2 секунды не трогать клавиши. Попадите в него.',
    hint:'Остановленный снаряд ждёт до 4 секунд. if (p.near(105)) p.burst() взорвёт его, когда бот окажется рядом.',
    total:1,unit:'',start:{x:140,y:-12},still:true,bot:2,foes:{2:{x:528,y:-12}},
    act:({heroes:[,,h]},{quiet})=>({2:walk(h.p,{x:528,y:quiet>=2*HZ&&(quiet-2*HZ)%110<60?200:-12},1)}),
    check:(w,run)=>run.quiet>=2*HZ?struck(w).length:0},
  {id:'runner',name:'Бегун',goal:'Попадите в бегуна три раза за 3 секунды. Попадания чаще трёх в секунду считаются за одно.',
    hint:'turnToward(p.nearest(200), 300) в on.tick ведёт снаряд к цели сам. Медленный снаряд поворачивает круче быстрого.',
    total:3,unit:'из 3',best:true,start:home,bot:1,foes:{1:{x:150,y:90}},
    // Uneven turns, so that a steady lead does not work.
    act:({tick,heroes:[,h]})=>({1:walk(h.p,{x:150+50*Math.sin(tick*.021),y:90+110*Math.sin(tick*.053)+50*Math.sin(tick*.117)},1)}),
    check:(w,run)=>{
      if(struck(w).length&&!(run.ticks-run.hits.at(-1)!<HZ/3))run.hits.push(run.ticks)
      return run.hits.filter(t=>run.ticks-t<=3*HZ).length
    }},
  {id:'thrift',name:'Бережливость',goal:'Уничтожьте мишень, потратив не больше '+BUDGET+' энергии. Прямого урона на это не хватит.',
    hint:'В on.hit команда poison превращает 2 энергии в 3 урона. Яд оставляет 1 HP, добивает только попадание.',
    // The last point of progress is the kill itself.
    total:BUDGET+1,unit:'энергии из '+BUDGET,start:home,still:true,foes:{1:{x:120,y:40}},
    check:w=>w.lab!.used>BUDGET?'Потрачено больше '+BUDGET+' энергии':w.effects.some(e=>e.kind==='burst'&&e.id)?BUDGET+1:w.lab!.used},
  {id:'guard',name:'Не пускать',goal:'12 секунд не пускайте бота в круг.',
    hint:'push с силой больше нуля отталкивает, slow в on.hit замедляет. Снаряд живёт 4 секунды, запаса на все сразу не хватит.',
    total:12,unit:'с из 12',start:home,waits:true,bot:2,foes:{2:{x:270,y:120}},ring:{x:-20,y:60,r:60},
    act:({heroes:[,,h]})=>({2:walk(h.p,{x:-20,y:60},.5)}),
    check:(w,run)=>{
      const {p,dead}=w.heroes[2]
      return !dead&&distance(p,w.ring!)<=w.ring!.r?'Бот вошёл в круг':seconds(run)
    }},
  {id:'sync',name:'Разом',goal:'Мишени стоят на разном расстоянии. Попадите во все три с разницей не больше 0,15 с.',
    hint:'Время полёта — расстояние, делённое на speed. Дальней мишени нужен быстрый снаряд, ближней медленный.',
    total:3,unit:'из 3',best:true,start:home,still:true,foes:{1:{x:-4,y:-11},2:{x:208,y:134},3:{x:29,y:247}},
    act:()=>({2:idle}),check:together(9)},
  {id:'store',name:'Запас',goal:'Нанесите 130 урона за полсекунды. У героя только 100 энергии, но она восстанавливается.',
    hint:'Энергия в снаряде не пропадает 4 секунды. Остановите его, накопите ещё и отправьте вместе со вторым: launch(800). Или пустите медленный снаряд первым.',
    total:130,unit:'урона из 130',best:true,start:home,still:true,foes:{1:{x:95,y:40}},
    check:(w,run)=>{
      const hit=w.effects.find(e=>e.kind==='hit'&&e.id===1)
      // last keeps the damage by the step it was done in.
      if(hit)run.last.set(run.ticks,hit.amount??0)
      return [...run.last].reduce((n,[t,amount])=>n+(run.ticks-t<=HZ/2?amount:0),0)
    }},
  {id:'through',name:'Сквозь стену',goal:'Окажитесь в круге за стеной. На дорогу есть полсекунды с момента, когда вы сойдёте с места.',
    hint:'self.jump(снаряд) переносит героя к своему снаряду. Проведите снаряд вокруг стены и прыгните.',
    total:1,unit:'',start:{x:418,y:-105},foes:{},ring:{x:418,y:95,r:40},
    check:(w,run)=>{
      const {p}=w.heroes[0]
      if(!run.hits.length&&distance(p,w.starts![0])>1)run.hits.push(run.ticks)
      if(!run.hits.length)return 0
      return run.ticks-run.hits[0]>HZ/2?'Дорога заняла больше половины секунды':Number(distance(p,w.ring!)<=w.ring!.r)
    }}
]

export type Mark={ops:number,energy:number}
export class Attempt{
  trial:Trial
  world:World
  run:Run={ticks:0,quiet:0,last:new Map(),hits:[],seen:[]}
  // The best progress of this attempt, or the reason of a failure.
  progress=0
  lost=''
  mark?:Mark
  constructor(trial:Trial,program:Program){
    this.trial=trial
    const {foes,start,ring}=trial
    this.world=createLab(program,false,labStarts.map((p,id)=>id?foes[id]??p:start))
    for(const h of this.world.heroes)if(h.id&&!foes[h.id])h.dead=Infinity
    this.world.targets=[1,2,3].filter(id=>id!==trial.bot)
    if(ring)this.world.ring=ring
  }
  step(input:Input){
    const {trial,world,run}=this,{lab}=world,pressed=input.fire||input.dash||input.extra
    const waiting=trial.waits&&!run.ticks&&!pressed
    lab!.armed=!!trial.armed&&!waiting
    run.quiet=pressed?0:run.quiet+1
    step(world,{0:trial.still?{...input,x:0,y:0}:input,...(waiting?{2:idle}:trial.act?.(world,run))})
    if(waiting||this.lost||this.mark)return
    run.ticks++
    if(trial.still&&distance(world.heroes[0].p,trial.start)>1){this.lost='Герой сошёл с места';return}
    const result=trial.check(world,run)
    if(typeof result==='string'){this.lost=result;return}
    this.progress=trial.best?Math.max(this.progress,result):result
    if(result>=trial.total)this.mark={ops:lab!.program.ops.length,energy:lab!.used}
  }
  get status(){
    const {trial:{unit,total},progress}=this
    return unit?Math.floor(Math.min(total,progress))+' '+unit:''
  }
}

// Fewest commands and least energy may come from two different programs.
export const better=(old:Mark|undefined,now:Mark):Mark=>old?{ops:Math.min(old.ops,now.ops),energy:Math.min(old.energy,now.energy)}:now
// Another tab may have better numbers for some trials and worse for others.
export function merge(a:Record<string,Mark>,b:Record<string,Mark>){
  const all={...a}
  for(const [id,mark] of Object.entries(b))all[id]=better(all[id],mark)
  return all
}
export const TRIALS_KEY='fork:trials:1'
export function readMarks(raw:string|null):Record<string,Mark>{
  const marks:Record<string,Mark>={}
  try{
    const data=JSON.parse(raw??'{}')
    for(const {id} of trials){
      const {ops,energy}=data?.[id]??{}
      if([ops,energy].every(n=>Number.isInteger(n)&&n>0))marks[id]={ops,energy}
    }
  }catch{ /* unreadable marks are only lost records */ }
  return marks
}
