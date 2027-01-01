// A ladder of duels against programs, from weak to strong. The order comes from the duels
// of the Lab, 48 starts against each of its eight rivals, points out of 100 in brackets.
// Only names live here, so the page does not load the compiler before the first duel.
export type Rung={name:string,about:string,
  // Programs that are not among the bundled samples.
  source?:string}
export const rungs:Rung[]=[
  {name:'Дробовик',about:'Сильный вблизи, издалека почти не попадает.'}, // 1
  {name:'Ядовитый шип',about:'Бьёт слабо, зато урон идёт и после попадания.'}, // 4
  {name:'Перехватчик',about:'Ловит ваши выстрелы щитом на лету.'}, // 13
  {name:'Рикошет',about:'Стены на его стороне.'}, // 21
  {name:'Заморозка',about:'Замедлит, а потом ударит копьём.'}, // 26
  {name:'Дрон-стрелок',about:'Пока вы бьёте дрона, хозяин цел.'}, // 29
  {name:'Рывок и мина',about:'Не бегите за ним по прямой.'}, // 32
  {name:'Узкий веер',about:'Ведёт ракету и делит её перед вами.'}, // 43
  {name:'Самонаведение',about:'Промахнуться ему трудно, а сбить можно.'}, // 51
  {name:'Зеркальный щит',about:'Вернёт вам ваш же выстрел.'}, // 67
  {name:'Воронка',about:'Притянет и взорвёт. Уходите прочь от неё.'}, // 76
  {name:'Снайпер',about:'Один быстрый точный выстрел.'}, // 78
  {name:'Хранитель',about:'Босс. Находит вас сам, тянет к себе и глотает ваши выстрелы.',source:`let guard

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

// The best result of every rung that has been climbed: fewest commands and shortest time in
// steps may come from different duels.
export type Best={ops:number,time:number}
export const LADDER_KEY='fork:ladder:1'
export function readLadder(raw:string|null):Record<string,Best>{
  const best:Record<string,Best>={}
  try{
    const data=JSON.parse(raw??'{}')
    for(const {name} of rungs){
      const {ops,time}=data?.[name]??{}
      if([ops,time].every(n=>Number.isInteger(n)&&n>0))best[name]={ops,time}
    }
  }catch{ /* unreadable results are only lost records */ }
  return best
}
export const improved=(old:Best|undefined,now:Best):Best=>old?{ops:Math.min(old.ops,now.ops),time:Math.min(old.time,now.time)}:now
// The first rung without a victory is open too, everything above it waits.
export const reached=(best:Record<string,Best>)=>{
  const i=rungs.findIndex(r=>!best[r.name])
  return i<0?rungs.length-1:i
}
