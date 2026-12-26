import type {Challenge} from './challenge.ts'

export const challenges:Challenge[]=[
  {
    id:'first-shot',title:'Первый выстрел',topic:'Событие и вызов функции',level:1,
    story:'Игрок нажимает ЛКМ и целится в красную мишень. Создай снаряд, который нанесёт ей хотя бы 30 урона.',
    hint:'Энергия снаряда становится уроном при прямом попадании.',
    starter:`let shot

on.press("LMB", () => {
  shot = projectile.create({
    speed: 300,
    energy: 10
  })
})`,
    scenes:[
      {name:'Мишень справа',hero:{x:-145,y:40},targets:{1:{x:205,y:40}},duration:2500,
        keys:[{t:200,cursor:{x:205,y:40},fire:true},{t:300,fire:false}],
        goals:[{kind:'damage',target:1,min:30}]},
      {name:'Мишень снизу',hero:{x:-145,y:40},targets:{1:{x:50,y:212}},duration:2500,
        keys:[{t:200,cursor:{x:50,y:212},fire:true},{t:300,fire:false}],
        goals:[{kind:'damage',target:1,min:30}]}
    ],
    par:{energy:30,ops:1}
  }
]
