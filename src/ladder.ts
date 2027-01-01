import type {Program} from './lab.ts'
import {HZ} from './abilities.ts'
import {kind} from './answers.ts'

// A ladder of duels against programs, from weak to strong. The order comes from the duels
// of the Lab, 48 starts against each of its eight rivals, points out of 100 in brackets.
// Only names live here, so the page does not load the compiler before the first duel.
export type Tip=[sample:string,why:string]
export type Rung={name:string,about:string,
  // Samples that beat this rival, of two different kinds, and why they do.
  tips:[Tip,Tip],
  // What the stars ask for: this many commands at most, and a victory within so many seconds.
  ops:number,time:number,
  // Programs that are not among the bundled samples.
  source?:string}
export const rungs:Rung[]=[
  {name:'Дробовик',about:'Сильный вблизи, издалека почти не попадает.',ops:2,time:15,
    tips:[['Управляемая ракета','Ведите её курсором издалека, куда дробь почти не долетает.'],
      ['Мина','Он идёт к вам сам. Поставьте её у него на пути.']]}, // 1
  {name:'Ядовитый шип',about:'Бьёт слабо, зато урон идёт и после попадания.',ops:2,time:15,
    tips:[['Самонаведение','Ракета сама довернёт к цели, а вы уходите от шипов.'],
      ['Зеркальный щит','Шип отлетит от щита обратно, и яд до вас не дойдёт.']]}, // 4
  {name:'Перехватчик',about:'Ловит ваши выстрелы щитом на лету.',ops:2,time:25,
    tips:[['Снайпер','Такую быструю пулю щит редко успевает поймать.'],
      ['Мина','Она ждёт на месте и взрывается рядом с ним.']]}, // 13
  {name:'Рикошет',about:'Стены на его стороне.',ops:2,time:15,
    tips:[['Дрон-стрелок','Дрон стреляет сам, а вы следите за отскоками.'],
      ['Заморозка','Замедлите его и добейте копьём.']]}, // 21
  {name:'Заморозка',about:'Замедлит, а потом ударит копьём.',ops:2,time:15,
    tips:[['Зеркальный щит','Лёд отлетит обратно и не замедлит вас.'],
      ['Узкий веер','Ведите ракету курсором и отпустите кнопку перед ним.']]}, // 26
  {name:'Дрон-стрелок',about:'Пока вы бьёте дрона, хозяин цел.',ops:2,time:15,
    tips:[['Снайпер','Бейте хозяина, пока дрон не встал.'],
      ['Самонаведение','Ракета найдёт хозяина, на дрон она не отвлекается.']]}, // 29
  {name:'Рывок и мина',about:'Не бегите за ним по прямой.',ops:2,time:15,
    tips:[['Снайпер','Стреляйте издалека и не подходите к минам.'],
      ['Зеркальный щит','Поставьте щит перед собой, выстрелы вернутся к нему.']]}, // 32
  {name:'Узкий веер',about:'Ведёт ракету и делит её перед вами.',ops:2,time:15,
    tips:[['Перехватчик','Щит найдёт ракету и проглотит её раньше, чем она разделится.'],
      ['Снайпер','Пока его ракета летит, вы успеете попасть.']]}, // 43
  {name:'Самонаведение',about:'Промахнуться ему трудно, а сбить можно.',ops:2,time:15,
    tips:[['Зеркальный щит','Ракета прилетит прямо в щит и повернёт назад.'],
      ['Воронка','Она тянет к себе, и ему трудно уйти от взрыва.']]}, // 51
  {name:'Зеркальный щит',about:'Вернёт вам ваш же выстрел.',ops:3,time:15,
    tips:[['Воронка','Она тянет самого соперника, щит этого не отражает.'],
      ['Дрон-стрелок','Дрон встанет сбоку и будет стрелять мимо щита.']]}, // 67
  {name:'Воронка',about:'Притянет и взорвёт. Уходите прочь от неё.',ops:2,time:15,
    tips:[['Снайпер','Стреляйте издалека, туда её тяга не достаёт.'],
      ['Самонаведение','Ракета довернёт к нему, даже если вас тянет в сторону.']]}, // 76
  {name:'Снайпер',about:'Один быстрый точный выстрел.',ops:3,time:15,
    tips:[['Зеркальный щит','Поставьте щит между вами, и пуля вернётся к хозяину.'],
      ['Снайпер','Ответьте тем же: на лестнице он стреляет реже вас.']]}, // 78
  {name:'Хранитель',about:'Босс. Находит вас сам, тянет к себе и глотает ваши выстрелы.',ops:3,time:15,
    tips:[['Зеркальный щит','Поставьте щит между вами, его снаряд отлетит обратно.'],
      ['Снайпер','Бейте издалека и сбоку, пока его щит не рядом.']],source:`let guard

on.press("LMB", () => {
  guard = projectile.create({ speed: 900, energy: 40 })
  guard.field(40, "absorb")
})

on.tick(p => {
  p.turnToward(p.nearest(320), 720)
  p.push(220, -200)
})

on.press("Space", () => {
  self.dash("move", 80)
})`} // 79
]
// The first rivals shoot slower and wider. At full strength the last ones would end a life in two seconds.
export const easeOf=(i:number)=>1-.5*i/(rungs.length-1)

// The best result of every rung that has been climbed: fewest commands, shortest time in
// steps and a victory without a death may come from different duels.
export type Best={ops:number,time:number,clean?:true}
export const LADDER_KEY='fork:ladder:1'
export function readLadder(raw:string|null):Record<string,Best>{
  const best:Record<string,Best>={}
  try{
    const data=JSON.parse(raw??'{}')
    for(const {name} of rungs){
      const {ops,time,clean}=data?.[name]??{}
      if([ops,time].every(n=>Number.isInteger(n)&&n>0))best[name]={ops,time,...clean===true&&{clean}}
    }
  }catch{ /* unreadable results are only lost records */ }
  return best
}
export const improved=(old:Best|undefined,now:Best):Best=>old?{ops:Math.min(old.ops,now.ops),time:Math.min(old.time,now.time),
  ...(old.clean||now.clean)&&{clean:true}}:now
// Three stars of a rung in a fixed order, and whether each of them is taken.
export const stars=({ops,time}:Rung,best?:Best):[what:string,taken:boolean][]=>[
  ['без гибели',!!best?.clean],
  ['до '+ops+' команд',!!best&&best.ops<=ops],
  ['до '+time+' с',!!best&&best.time<=time*HZ]
]
// Nobody needs the advice to play what he has just lost with.
export const advice=({tips}:Rung,mine:Program,sample:(name:string)=>Program):Tip=>
  tips.find(([name])=>kind(sample(name))!==kind(mine))!
// The first rung without a victory is open too, everything above it waits.
export const reached=(best:Record<string,Best>)=>{
  const i=rungs.findIndex(r=>!best[r.name])
  return i<0?rungs.length-1:i
}
