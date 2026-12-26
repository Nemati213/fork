import {HZ,idle,type Input} from './abilities.ts'
import {angle,distance,type Point} from './map.ts'
import {compile,LabError} from './lab-compiler.ts'
import type {Program} from './lab.ts'
import {createLab,step,type World} from './world.ts'

// Bump when simulation or grading rules change. Stored with every submission.
export const ENGINE=1
export type Key={t:number,fire?:boolean,dash?:boolean,x?:number,y?:number,cursor?:Point}
// Targets 1 and 3 stand still, target 2 is the bot that can move and shoot.
export type Goal=
  {kind:'damage',target:1|2|3,min:number} |
  {kind:'down',target:1|2|3} |
  {kind:'spare',target:1|2|3} |
  {kind:'total',min:number} |
  {kind:'blocked',min:number} |
  {kind:'hp',min:number} |
  {kind:'energy',max:number} |
  {kind:'reach',p:Point,radius:number}
export type Scene={
  name:string,hero:Point,targets:Partial<Record<1|2|3,Point>>,
  armed?:boolean,still?:boolean,keys:Key[],duration:number,goals:Goal[]
}
export type Challenge={
  id:string,title:string,topic:string,level:1|2|3,story:string,hint:string,
  starter:string,scenes:Scene[],par:{energy:number,ops:number}
}
export type GoalResult={text:string,ok:boolean,value:number}
export type SceneResult={name:string,ok:boolean,energy:number,error:string,goals:GoalResult[]}
export type Report={
  ok:boolean,passed:number,total:number,stars:number,energy:number,ops:number,
  error:string,line:number,scenes:SceneResult[],engine:number
}
export const targetNames={1:'красная мишень',2:'фиолетовый бот',3:'оранжевая мишень'} as const
// Unused targets wait in a far corner, out of reach of every sensor and shot.
const parked:Record<1|2|3,Point>={1:{x:1900,y:1400},2:{x:-1900,y:1400},3:{x:1900,y:-1400}}

export function goalText(g:Goal){
  switch(g.kind){
    case 'damage':return 'Нанести '+g.min+' урона: '+targetNames[g.target]
    case 'down':return 'Уничтожить: '+targetNames[g.target]
    case 'spare':return 'Не задеть: '+targetNames[g.target]
    case 'total':return 'Нанести '+g.min+' урона всем целям вместе'
    case 'blocked':return 'Заблокировать '+g.min+' урона'
    case 'hp':return 'Сохранить не меньше '+g.min+' здоровья'
    case 'energy':return 'Потратить не больше '+g.max+' энергии'
    case 'reach':return 'Закончить в отмеченном круге'
  }
}

// One scene played with a scripted player. The page and the server share it,
// so a student sees exactly the run that is graded.
export class Run{
  world:World
  scene:Scene
  energy=0
  low=100
  error=''
  damage=[0,0,0,0]
  downs=[0,0,0,0]
  cursor:Point
  constructor(program:Program,scene:Scene){
    this.scene=scene
    const starts=[scene.hero,...([1,2,3] as const).map(id=>scene.targets[id]??parked[id])]
    this.world=createLab(program,!!scene.armed,starts,!!scene.still)
    this.cursor=scene.keys.find(k=>k.cursor)?.cursor??{x:scene.hero.x+200,y:scene.hero.y}
  }
  get time(){return this.world.tick*1000/HZ}
  get done(){return this.time>=this.scene.duration}
  input():Input{
    const {keys}=this.scene,t=this.time
    const held={fire:false,dash:false,x:0,y:0}
    let from:Key|undefined,to:Key|undefined
    for(const k of keys){
      if(k.t<=t){
        for(const name of ['fire','dash'] as const)if(k[name]!==undefined)held[name]=k[name]!
        for(const name of ['x','y'] as const)if(k[name]!==undefined)held[name]=k[name]!
        if(k.cursor)from=k
      }else if(k.cursor&&!to)to=k
    }
    // The hand glides between cursor keyframes.
    if(from?.cursor){
      const f=to?.cursor?(t-from.t)/(to.t-from.t):0,a=from.cursor,b=to?.cursor??a
      this.cursor={x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f}
    }
    return {...idle,...held,aim:angle(this.world.heroes[0].p,this.cursor),cursor:this.cursor}
  }
  // The page can pass live input to let a student try the scene by hand.
  step(input=this.input()){
    const {world}=this,lab=world.lab!
    lab.spent=0
    step(world,{0:input})
    this.energy+=lab.spent
    if(lab.error&&!this.error)this.error=lab.error
    this.low=Math.min(this.low,world.heroes[0].dead?0:world.heroes[0].hp)
    for(const e of world.effects){
      if(e.source!==0||!e.id)continue
      if(e.kind==='hit')this.damage[e.id]+=e.amount??0
      if(e.kind==='burst')this.downs[e.id]++
    }
  }
  check(g:Goal):GoalResult{
    const me=this.world.heroes[0]
    const [value,ok]=((): [number,boolean]=>{
      switch(g.kind){
        case 'damage':return [this.damage[g.target],this.damage[g.target]>=g.min]
        case 'down':return [this.downs[g.target],this.downs[g.target]>0]
        case 'spare':return [this.damage[g.target],!this.damage[g.target]]
        case 'total':{const sum=this.damage.reduce((a,b)=>a+b,0);return [sum,sum>=g.min]}
        case 'blocked':return [this.world.lab!.blocked,this.world.lab!.blocked>=g.min]
        case 'hp':return [this.low,this.low>=g.min]
        case 'energy':return [this.energy,this.energy<=g.max]
        case 'reach':{const d=Math.round(distance(me.p,g.p));return [d,!me.dead&&d<=g.radius]}
      }
    })()
    return {text:goalText(g),ok,value}
  }
  result():SceneResult{
    const goals=this.scene.goals.map(g=>this.check(g))
    return {name:this.scene.name,ok:goals.every(g=>g.ok),energy:this.energy,error:this.error,goals}
  }
}

export function grade(source:string,challenge:Challenge):Report{
  const empty={passed:0,total:challenge.scenes.length,stars:0,energy:0,ops:0,scenes:[],engine:ENGINE}
  let program:Program
  try{program=compile(source)}
  catch(e){
    if(!(e instanceof LabError))throw e
    return {...empty,ok:false,error:'Строка '+e.line+' · '+e.message,line:e.line}
  }
  const scenes=challenge.scenes.map(scene=>{
    const run=new Run(program,scene)
    while(!run.done)run.step()
    return run.result()
  })
  const passed=scenes.filter(s=>s.ok).length,ok=passed===scenes.length
  const energy=Math.max(...scenes.map(s=>s.energy)),ops=program.ops.length
  const stars=ok?1+Number(energy<=challenge.par.energy)+Number(ops<=challenge.par.ops):0
  return {...empty,ok,passed,stars,energy,ops,scenes,error:scenes.find(s=>s.error)?.error??'',line:0}
}
