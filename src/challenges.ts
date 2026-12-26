import type {Challenge,Goal,Key} from './challenge.ts'
import type {Point} from './map.ts'

const p=(x:number,y:number)=>({x,y})
const click=(cursor:Point,t=200,hold=100):Key[]=>[{t,cursor,fire:true},{t:t+hold,fire:false}]
const hit=(target:1|2|3,min:number):Goal=>({kind:'damage',target,min})
const budget=(max:number):Goal=>({kind:'energy',max})

export const challenges:Challenge[]=[
  {
    id:'first-shot',title:'Первый выстрел',topic:'Событие и вызов функции',level:1,
    story:'Ты целишься в красную мишень и нажимаешь ЛКМ. Создай снаряд, который нанесёт ей хотя бы 30 урона.',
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
  },
  {
    id:'lead',title:'Наперерез',topic:'Скорость и запас энергии',level:1,
    story:'Ты целишься чуть впереди движущегося бота. Успей попасть в него и потрать не больше 21 единицы энергии.',
    hint:'Если бот успел пробежать перед снарядом, меняй скорость. За урон отвечает другое число.',
    starter:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 270, energy: 14 })
})`,
    scenes:[
      {name:'Бот внизу',hero:p(0,-110),targets:{2:p(0,245)},duration:1700,
        keys:click(p(90,245),150),goals:[hit(2,16),budget(21)]},
      {name:'Дальний переход',hero:p(-80,300),targets:{2:p(-80,-150)},duration:2100,
        keys:click(p(47,-150),300),goals:[hit(2,16),budget(21)]}
    ],
    par:{energy:20,ops:2}
  },
  {
    id:'fork',title:'Развилка',topic:'Порядок команд и split',level:1,
    story:'Ты нажимаешь ЛКМ между двумя мишенями. Раздели снаряд прямо на старте, чтобы попасть в обе.',
    hint:'Прочти обработчик сверху вниз. Что хранится в shot в момент деления?',
    starter:`let shot

on.press("LMB", () => {
  shot.split(2, 80)
  shot = projectile.create({ speed: 300, energy: 26 })
})`,
    scenes:[
      {name:'Вправо',hero:p(-150,40),targets:{1:p(80,-150),3:p(80,230)},duration:1400,
        keys:click(p(160,40)),goals:[hit(1,11),hit(3,11),budget(32)]},
      {name:'Вниз',hero:p(0,-95),targets:{1:p(-160,100),3:p(160,100)},duration:1300,
        keys:click(p(0,210),300),goals:[hit(1,11),hit(3,11),budget(32)]}
    ],
    par:{energy:30,ops:3}
  },
  {
    id:'release',title:'До сигнала',topic:'Отпускание кнопки и on.release',level:1,
    story:'Ты держишь ЛКМ, пока снаряд летит к развилке. Отпусти кнопку, чтобы разослать осколки к двум мишеням.',
    hint:'У кнопки есть отдельное событие для конца удержания. Ссылка на летящий снаряд уже есть в shot.',
    starter:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 38 })
  shot.split(2, 110)
})

on.release("LMB", () => {
})`,
    scenes:[
      {name:'Удержание 600 мс',hero:p(-200,40),targets:{1:p(90,-117),3:p(90,197)},duration:1600,
        keys:click(p(-20,40),200,600),goals:[hit(1,16),hit(3,16),budget(46)]},
      {name:'Удержание 1100 мс',hero:p(-360,60),targets:{1:p(95,-118),3:p(95,238)},duration:2100,
        keys:click(p(-30,60),200,1100),goals:[hit(1,16),hit(3,16),budget(46)]}
    ],
    par:{energy:42,ops:3}
  },
  {
    id:'bend',title:'За углом',topic:'Удержание и поворот к курсору',level:1,
    story:'Ты зажимаешь ЛКМ и ведёшь курсор в обход стены к красной мишени. Заставь ракету поворачивать за ним весь полёт.',
    hint:'Один поворот при запуске не поможет, если курсор ещё не сдвинулся. Какое событие повторяется при зажатой кнопке?',
    starter:`let rocket

on.press("LMB", () => {
  rocket = projectile.create({ speed: 270, energy: 26 })
  rocket.turnToward(input.cursor, 360)
})

on.hold("LMB", () => {
})`,
    scenes:[
      {name:'Над стеной',hero:p(175,0),targets:{1:p(640,0)},duration:2700,
        keys:[{t:100,fire:true,cursor:p(565,-195)},{t:1250,cursor:p(565,-195)},
          {t:1500,cursor:p(640,0)},{t:2550,fire:false}],goals:[hit(1,19),budget(27)]},
      {name:'Под стеной',hero:p(640,-10),targets:{1:p(150,-20)},duration:2600,
        keys:[{t:200,fire:true,cursor:p(265,165)},{t:1150,cursor:p(265,165)},
          {t:1400,cursor:p(150,-20)},{t:2500,fire:false}],goals:[hit(1,19),budget(27)]}
    ],
    par:{energy:27,ops:3}
  },
  {
    id:'twin-fans',title:'Общий угол',topic:'Одна константа для двух залпов',level:1,
    story:'Ты стреляешь при нажатии и отпускании ЛКМ. Настрой оба веера одним углом. Попади в каждую мишень один раз, а в бота дважды.',
    hint:'Измени угол в одном месте и проследи за внешними осколками. Каждый отклоняется на половину угла веера.',
    starter:`const spread = 36
let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 24 })
  shot.split(2, spread)
})

on.release("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 24 })
  shot.split(2, spread)
})`,
    scenes:[
      {name:'Дуга справа',hero:p(-155,40),targets:{1:p(-55,-160),2:p(100,40),3:p(-55,240)},still:true,duration:1900,
        keys:[{t:200,fire:true,cursor:p(45,-85)},{t:900,fire:false,cursor:p(45,165)}],
        goals:[hit(1,10),hit(2,20),hit(3,10),budget(56)]},
      {name:'Дуга снизу',hero:p(0,-110),targets:{1:p(-258,20),2:p(0,215),3:p(258,20)},still:true,duration:2000,
        keys:[{t:100,fire:true,cursor:p(-155,140)},{t:1100,fire:false,cursor:p(155,140)}],
        goals:[hit(1,10),hit(2,20),hit(3,10),budget(56)]}
    ],
    par:{energy:52,ops:5}
  },
  {
    id:'fuse',title:'Встроенный таймер',topic:'Шаг симуляции и возраст снаряда',level:2,
    story:'Ты то коротко кликаешь, то держишь ЛКМ. Пусть снаряд каждый раз пролетает около 360 единиц и сам делится перед мишенями.',
    hint:'Возраст измеряется в миллисекундах от запуска. Сколько времени займёт путь при твоей скорости?',
    starter:`let shell

on.press("LMB", () => {
  shell = projectile.create({ speed: 400, energy: 26 })
})

on.tick(p => {
  if (p.age >= 300) p.split(2, 40)
})`,
    scenes:[
      {name:'Короткий клик',hero:p(-395,45),targets:{1:p(250,-60),3:p(250,150)},duration:2200,
        keys:click(p(250,45)),goals:[hit(1,11),hit(3,11),budget(32)]},
      {name:'Долгое нажатие',hero:p(295,42),targets:{1:p(-305,-46),3:p(-305,130)},duration:2500,
        keys:click(p(-305,42),100,1900),goals:[hit(1,11),hit(3,11),budget(32)]}
    ],
    par:{energy:30,ops:3}
  },
  {
    id:'mine',title:'Засада',topic:'Остановка и условие близости',level:2,
    story:'Ты посылаешь мину к дорожке бота. Останови её у дорожки и дождись бота, даже если он придёт только на обратном пути.',
    hint:'Таймер подсказывает, когда тормозить. Для взрыва проверяй близость цели на каждом шаге после остановки.',
    starter:`let mine

on.press("LMB", () => {
  mine = projectile.create({ speed: 300, energy: 25 })
})

on.tick(p => {
  if (p.age >= 700) {
    p.stop()
    p.burst()
  }
})`,
    scenes:[
      {name:'На пути вправо',hero:p(120,-110),targets:{2:p(-84,155)},duration:2300,
        keys:click(p(120,100),100),goals:[hit(2,8),budget(27)]},
      {name:'На обратном пути',hero:p(-90,-100),targets:{2:p(0,165)},duration:4200,
        keys:click(p(-90,110),200),goals:[hit(2,8),budget(27)]}
    ],
    par:{energy:26,ops:4}
  },
  {
    id:'twins',title:'Два заряда',topic:'Один on.tick для нескольких снарядов',level:2,
    story:'Ты запускаешь два заряда одним кликом. Взорви их через секунду, один у ближней мишени, другой у дальней.',
    hint:'Оба заряда получат свой вызов on.tick. Что изменить, чтобы за ту же секунду второй пролетел втрое дальше?',
    starter:`let slow, fast

on.press("LMB", () => {
  slow = projectile.create({ speed: 170, energy: 14 })
})

on.tick(p => {
  if (p.age >= 1000) p.burst()
})`,
    scenes:[
      {name:'Ближняя сверху',hero:p(-330,40),targets:{1:p(-160,-35),3:p(160,115)},duration:1800,
        keys:click(p(250,40)),goals:[hit(1,8),hit(3,8),budget(34)]},
      {name:'Ближняя снизу',hero:p(270,60),targets:{1:p(80,145),3:p(-255,-10)},duration:1700,
        keys:click(p(-290,60),100),goals:[hit(1,8),hit(3,8),budget(34)]}
    ],
    par:{energy:32,ops:4}
  },
  {
    id:'lock',title:'Ложная цель',topic:'Поиск ближайшей видимой цели',level:2,
    story:'Ты стреляешь вдоль ряда мишеней. Проведи ракету мимо оранжевой и наведи её на красную с любой стороны дорожки.',
    hint:'Ближайшая цель меняется по ходу полёта. Вспомни, как отложить действие, пока ракета не минует первую мишень.',
    starter:`let rocket

on.press("LMB", () => {
  rocket = projectile.create({ speed: 300, energy: 28 })
})

on.tick(p => {
  p.turnToward(p.nearest(270), 360)
})`,
    scenes:[
      {name:'Поворот вверх',hero:p(-335,40),targets:{1:p(145,-105),3:p(-205,110)},duration:2700,
        keys:click(p(260,40)),goals:[hit(1,14),{kind:'spare',target:3},budget(34)]},
      {name:'Поворот вниз',hero:p(-315,25),targets:{1:p(210,205),3:p(-145,-55)},duration:2800,
        keys:click(p(290,25),100),goals:[hit(1,14),{kind:'spare',target:3},budget(34)]}
    ],
    par:{energy:32,ops:3}
  },
  {
    id:'absorb',title:'Под обстрелом',topic:'Поглощение выстрелов полем',level:2,
    story:'Ты нажимаешь ЛКМ один раз перед обстрелом. Поглоти три выстрела, сохрани всё здоровье и не задень бота.',
    hint:'Остановленный снаряд может держать поле около тебя. Оставь в нём энергию и на само поле, и на каждый удар.',
    starter:`let shield

on.press("LMB", () => {
  shield = projectile.create({ speed: 120, energy: 47 })
  shield.stop()
})`,
    scenes:[
      {name:'Огонь справа',hero:p(-120,40),targets:{2:p(185,40)},armed:true,still:true,duration:4300,
        keys:click(p(185,40)),goals:[{kind:'blocked',min:42},{kind:'hp',min:100},{kind:'spare',target:2},budget(50)]},
      {name:'Бот на ходу',hero:p(0,225),targets:{2:p(-105,-105)},armed:true,duration:4400,
        keys:click(p(-105,-105),350),goals:[{kind:'blocked',min:42},{kind:'hp',min:100},{kind:'spare',target:2},budget(50)]}
    ],
    par:{energy:49,ops:4}
  },
  {
    id:'reflect',title:'Обратная почта',topic:'Отражение и цена возврата выстрела',level:3,
    story:'Ты ставишь щит напротив бота. Верни ему три выстрела и выиграй обмен без потери здоровья.',
    hint:'Сравни режимы поля. Чтобы выстрел вернулся к стрелку, его путь должен проходить через центр щита.',
    starter:`let shield

on.press("LMB", () => {
  shield = projectile.create({ speed: 120, energy: 51 })
  shield.stop()
  shield.field(55, "absorb")
})`,
    scenes:[
      {name:'Короткая дистанция',hero:p(220,0),targets:{2:p(0,0)},armed:true,still:true,duration:4200,
        keys:click(p(0,0)),goals:[{kind:'blocked',min:42},hit(2,42),{kind:'hp',min:100},budget(58)]},
      {name:'По диагонали',hero:p(-80,175),targets:{2:p(115,-20)},armed:true,still:true,duration:4800,
        keys:click(p(115,-20),400),goals:[{kind:'blocked',min:42},hit(2,42),{kind:'hp',min:100},budget(58)]}
    ],
    par:{energy:57,ops:4}
  },
  {
    id:'intercept',title:'На перехват',topic:'Наведение на чужой снаряд через incoming',level:3,
    story:'Ты уходишь вбок сразу после выстрела бота и запускаешь перехватчик. Перехвати пулю, пока она летит мимо.',
    hint:'Двигай поле вместе со снарядом. Чтобы успеть к пуле, следи за ней и поворачивай достаточно быстро.',
    starter:`let guard

on.press("LMB", () => {
  guard = projectile.create({ speed: 410, energy: 28 })
  guard.field(65, "absorb")
})

on.tick(p => {
  p.turnToward(p.nearest(290), 360)
})`,
    scenes:[
      {name:'Шаг вниз',hero:p(-200,0),targets:{2:p(210,0)},armed:true,still:true,duration:1650,
        keys:[{t:500,y:1},{t:950,y:0,fire:true,cursor:p(210,127)},{t:1050,fire:false}],
        goals:[{kind:'blocked',min:14},{kind:'spare',target:2},budget(34)]},
      {name:'Шаг вверх',hero:p(225,120),targets:{2:p(-145,120)},armed:true,still:true,duration:1550,
        keys:[{t:500,y:-1},{t:900,y:0,fire:true,cursor:p(-145,7)},{t:1000,fire:false}],
        goals:[{kind:'blocked',min:14},{kind:'spare',target:2},budget(34)]}
    ],
    par:{energy:32,ops:4}
  },
  {
    id:'drone',title:'Дрон на посту',topic:'Прицельная стрельба объекта и интервал',level:3,
    story:'Ты ставишь дрон между собой и мишенями и переводишь прицел с одной на другую. Дай дрону время на поворот и настрой стрельбу так, чтобы обе получили по два попадания.',
    hint:'Второй параметр shoot задаёт паузу после выстрела. Сопоставь её со временем, которое курсор проводит на каждой мишени.',
    starter:`let drone

on.press("LMB", () => {
  drone = projectile.create({ speed: 250, energy: 76 })
})

on.tick(p => {
  if (p.age >= 680) {
    p.stop()
    p.turnToward(input.cursor, 480)
  }
  if (p.age >= 1000) p.shoot(14, 1800)
})`,
    scenes:[
      {name:'Сначала красная',hero:p(-235,40),targets:{1:p(115,-100),3:p(115,180)},duration:3370,
        keys:[{t:100,fire:true,cursor:p(0,40)},{t:200,fire:false},{t:600,cursor:p(0,40)},
          {t:800,cursor:p(115,-100)},{t:1840,cursor:p(115,-100)},{t:2040,cursor:p(115,180)}],
        goals:[hit(1,25),hit(3,25),budget(82)]},
      {name:'Сначала оранжевая',hero:p(240,60),targets:{1:p(-135,-80),3:p(-135,210)},duration:3470,
        keys:[{t:200,fire:true,cursor:p(0,60)},{t:350,fire:false},{t:650,cursor:p(0,60)},
          {t:860,cursor:p(-135,210)},{t:1940,cursor:p(-135,210)},{t:2180,cursor:p(-135,-80)}],
        goals:[hit(1,25),hit(3,25),budget(82)]}
    ],
    par:{energy:80,ops:5}
  },
  {
    id:'cover',title:'Выстрел из-за угла',topic:'Направление рывка и точка запуска',level:3,
    story:'Ты целишься в красную мишень и нажимаешь Space. Попади в неё и укройся от огня бота в круге за стеной.',
    hint:'Право и лево отсчитываются от прицела. Представь, откуда полетит снаряд, если сначала переместить героя.',
    starter:`let shot

on.press("Space", () => {
  self.dash("aim", 140)
  shot = projectile.create({ speed: 520, energy: 28 })
})`,
    scenes:[
      {name:'Взгляд вправо',hero:p(-700,-140),targets:{1:p(-380,-140),2:p(-430,-100)},armed:true,still:true,duration:1600,
        keys:[{t:200,dash:true,cursor:p(-380,-140)},{t:350,dash:false}],
        goals:[hit(1,24),{kind:'reach',p:p(-700,0),radius:34},{kind:'hp',min:100},budget(62)]},
      {name:'Взгляд влево',hero:p(-360,165),targets:{1:p(-710,165),2:p(-635,125)},armed:true,still:true,duration:1700,
        keys:[{t:300,dash:true,cursor:p(-710,165)},{t:450,dash:false}],
        goals:[hit(1,24),{kind:'reach',p:p(-360,25),radius:34},{kind:'hp',min:100},budget(62)]}
    ],
    par:{energy:58,ops:3}
  },
  {
    id:'duet',title:'Щит и залп',topic:'Раздельные обработчики для Space и ЛКМ',level:3,
    story:'Ты ставишь щит на Space и запускаешь снаряд на ЛКМ. Защити себя от двух выстрелов и порази обе мишени, даже когда нажимаешь кнопки одновременно.',
    hint:'Проверь, к каким объектам применяется таймер. У on.tick можно указать клавишу, которая запустила снаряд.',
    starter:`let shield, shell

on.press("Space", () => {
  shield = projectile.create({ speed: 120, energy: 38 })
  shield.stop()
  shield.field(55, "absorb")
})

on.press("LMB", () => {
  shell = projectile.create({ speed: 300, energy: 50 })
})

on.tick(p => {
  if (p.age >= 500) p.split(2, 90)
})`,
    scenes:[
      {name:'Обе кнопки сразу',hero:p(-110,40),targets:{1:p(190,-110),2:p(-400,40),3:p(190,190)},armed:true,still:true,duration:2700,
        keys:[{t:150,dash:true,fire:true,cursor:p(190,40)},{t:300,dash:false,fire:false}],
        goals:[hit(1,21),hit(3,21),{kind:'blocked',min:28},{kind:'hp',min:100},budget(96)]},
      {name:'Сперва защита',hero:p(140,40),targets:{1:p(-180,205),2:p(125,-125),3:p(-180,-125)},armed:true,still:true,duration:2600,
        keys:[{t:100,dash:true,cursor:p(125,-125)},{t:250,dash:false},...click(p(-200,40),1100)],
        goals:[hit(1,21),hit(3,21),{kind:'blocked',min:28},{kind:'hp',min:100},budget(96)]}
    ],
    par:{energy:94,ops:6}
  }
]
