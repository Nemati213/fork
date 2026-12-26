export const solutions:Record<string,{source:string,note:string}>={
  'first-shot':{
    source:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 30 })
})`,
    note:'Попросите показать, где обрабатывается нажатие и где создаётся снаряд. При прямом попадании скорость меняет время полёта, а энергия определяет урон.'
  },
  lead:{
    source:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 550, energy: 19 })
})`,
    note:'Пусть ученик меняет параметры по одному. Если повысить только энергию, в первой сцене снаряд по-прежнему пролетит за спиной бота.'
  },
  fork:{
    source:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 26 })
  shot.split(2, 80)
})`,
    note:'До создания снаряда имя shot ни на что не указывает. Попросите предсказать урон каждого осколка после перестановки команд.'
  },
  release:{
    source:`let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 38 })
})

on.release("LMB", () => {
  shot.split(2, 110)
})`,
    note:'Сравните точку разделения при двух длительностях удержания. При отпускании ученики часто создают новый снаряд и теряют ссылку на первый.'
  },
  bend:{
    source:`let rocket

on.press("LMB", () => {
  rocket = projectile.create({ speed: 270, energy: 26 })
})

on.hold("LMB", () => {
  rocket.turnToward(input.cursor, 360)
})`,
    note:'Покажите на замедлении, когда меняется курс. Если перенести в hold ещё и создание, герой быстро истратит запас энергии.'
  },
  'twin-fans':{
    source:`const spread = 64
let shot

on.press("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 24 })
  shot.split(2, spread)
})

on.release("LMB", () => {
  shot = projectile.create({ speed: 300, energy: 24 })
  shot.split(2, spread)
})`,
    note:'Предложите изменить угол на несколько градусов и проследить за обоими веерами. Два одинаковых литерала тоже сработают, но при настройке один легко забыть.'
  },
  fuse:{
    source:`let shell

on.press("LMB", () => {
  shell = projectile.create({ speed: 400, energy: 26 })
})

on.tick(p => {
  if (p.age >= 900) p.split(2, 40)
})`,
    note:'При скорости 400 путь в 360 единиц занимает 0,9 секунды. Проверьте, что ученик перевёл время в миллисекунды и ведёт отсчёт от запуска.'
  },
  mine:{
    source:`let mine

on.press("LMB", () => {
  mine = projectile.create({ speed: 300, energy: 25 })
})

on.tick(p => {
  if (p.age >= 700) {
    p.stop()
    if (p.near(105)) p.burst()
  }
})`,
    note:'Попросите найти шаг, на котором мина уже стоит, а цели рядом ещё нет. Слишком большой радиус сенсора вызовет взрыв вне зоны поражения.'
  },
  twins:{
    source:`let slow, fast

on.press("LMB", () => {
  slow = projectile.create({ speed: 170, energy: 14 })
  fast = projectile.create({ speed: 510, energy: 14 })
})

on.tick(p => {
  if (p.age >= 1000) p.burst()
})`,
    note:'За одну секунду заряды проходят разные расстояния. Второй обработчик не нужен, один и тот же код выполняется отдельно для каждого заряда.'
  },
  lock:{
    source:`let rocket

on.press("LMB", () => {
  rocket = projectile.create({ speed: 300, energy: 28 })
})

on.tick(p => {
  if (p.age >= 1400) p.turnToward(p.nearest(270), 360)
})`,
    note:'Попросите сравнить расстояния от ракеты до мишеней в момент включения сенсора. Ранний поиск ведёт ракету к оранжевой мишени.'
  },
  absorb:{
    source:`let shield

on.press("LMB", () => {
  shield = projectile.create({ speed: 120, energy: 47 })
  shield.stop()
  shield.field(36, "absorb")
})`,
    note:'Три пули отнимают у щита 42 энергии. В расчёте часто забывают ещё одну единицу за остановку и две за включение поля.'
  },
  reflect:{
    source:`let shield

on.press("LMB", () => {
  shield = projectile.create({ speed: 120, energy: 55 })
  shield.stop()
  shield.field(55, "reflect")
})`,
    note:'Сравните счётчики блока и урона боту. Каждое отражение обходится на две единицы дороже поглощения, а смещённый щит отправит пулю вбок.'
  },
  intercept:{
    source:`let guard

on.press("LMB", () => {
  guard = projectile.create({ speed: 410, energy: 28 })
  guard.field(65, "absorb")
})

on.tick(p => {
  p.turnToward(p.incoming(290), 640)
})`,
    note:'Пусть ученик покажет, где находятся бот и его пуля после шага вбок. Наведение на бота ведёт поле мимо пули.'
  },
  drone:{
    source:`let drone

on.press("LMB", () => {
  drone = projectile.create({ speed: 250, energy: 76 })
})

on.tick(p => {
  if (p.age >= 680) {
    p.stop()
    p.turnToward(input.cursor, 480)
  }
  if (p.age >= 1000) p.shoot(14, 600)
})`,
    note:'Попросите выписать возраст дрона в моменты четырёх выстрелов и отметить смену цели. При слишком короткой паузе дрон истратит запас до второго наведения.'
  },
  cover:{
    source:`let shot

on.press("Space", () => {
  shot = projectile.create({ speed: 520, energy: 28 })
  self.dash("right", 140)
})`,
    note:'Попросите показать правую сторону героя при каждом направлении прицела. Если поменять команды местами, выстрел уйдёт из укрытия прямо в стену.'
  },
  duet:{
    source:`let shield, shell

on.press("Space", () => {
  shield = projectile.create({ speed: 120, energy: 38 })
  shield.stop()
  shield.field(55, "absorb")
})

on.press("LMB", () => {
  shell = projectile.create({ speed: 300, energy: 50 })
})

on.tick("LMB", p => {
  if (p.age >= 500) p.split(2, 90)
})`,
    note:'В исходной программе таймер делит и носитель щита. Попросите объяснить, как фильтр по клавише сохраняет щит при одновременном запуске обоих объектов.'
  }
}
