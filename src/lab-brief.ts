import {dashDirections,HZ,MAX_SHOTS,SKILL_COOLDOWN} from './abilities.ts'
import {MAX_PARAMS,samples} from './lab-compiler.ts'
import {BOUNCE_COST,FUSE,GRIP,limits,MAX_OPS,PUSH_UNITS} from './lab.ts'

const from=(key:keyof typeof limits)=>limits[key].join(limits[key][0]<0?'…':'–')
const shown=['Управляемая ракета','Рывок и мина','Дрон-стрелок']

// Everything an outside assistant needs to write a program that compiles here.
// The numbers come from the engine, so the text cannot fall behind the rules.
export function brief(source:string,error=''){
  return `Помоги написать способность для браузерной игры FORK. Герой ходит по арене (WASD), целится мышью и действует на ЛКМ и Space. Программа управляет только его снарядами и рывком.

Язык — маленькая часть JavaScript. Кроме перечисленного ничего нет: ни функций, ни циклов, ни else, ни выражений, ни Math, ни console. Все числа целые.

ОБЪЯВЛЕНИЯ (только на верхнем уровне)
let rocket — имя для снаряда, без начального значения.
const angle = 60 — число. Имя можно подставить вместо любого числа в командах и условиях, в том числе с минусом.
const angle = param(60, 20, 120) — число с ползунком: значение, минимум, максимум. До ${MAX_PARAMS} штук. Программа должна быть верной на всём диапазоне.

СОБЫТИЯ (клавиши "LMB" и "Space")
on.press("LMB", () => { … }) — первый шаг нажатия.
on.hold("LMB", () => { … }) — каждый следующий шаг удержания.
on.release("LMB", () => { … }) — отпускание.
on.tick(p => { … }) — каждый шаг для каждого своего созданного снаряда p. on.tick("Space", p => { … }) — только для созданных этой клавишей. В секунде ${HZ} шагов.

КОМАНДЫ
rocket = projectile.create({ speed: 220, energy: 40 }) — запуск из героя по прицелу. speed ${from('speed')} единиц/с, energy ${from('energy')} из запаса героя, это и урон. Живёт до 4 с. По желанию ещё angle: 30 — отклонение от прицела на ${from('angle')} градусов, минус влево, и bounces: 2 — отскоки от стен, ${from('bounces')}, каждый стоит герою ещё ${BOUNCE_COST} энергии. Чтобы управлять несколькими снарядами, запустите каждый под своим именем. В on.tick создавать нельзя.
self.dash("move", 160) — рывок героя на ${from('range')}, только в press и release. Направления: ${dashDirections.join(', ')}. Цена — квадрат пути / 800, перезарядка ${SKILL_COOLDOWN/HZ} с.
rocket.turnToward(input.cursor, 180) — поворот к курсору, ${from('rate')} градусов/с. Вместо input.cursor можно self (вернуться к герою), rocket.nearest(200) (ближайший видимый противник) или rocket.incoming(200) (чужой выстрел), радиус ${from('radius')}.
rocket.split(8, 360) — ${limits.count.join('–')} осколков в угле ${from('spread')}, остаток энергии делится между ними. Осколки больше не управляются.
rocket.stop() — остановить, повторный вызов бесплатный. rocket.burst() — остановиться и через ${FUSE/HZ} с взорваться, урон делится между целями рядом.
rocket.field(45, "absorb") — щит радиусом ${from('size')} вокруг снаряда: "absorb" поглощает чужие выстрелы, "reflect" отражает.
rocket.shoot(8, 700) — снаряд стреляет вперёд: энергия ${from('power')}, пауза ${from('interval')} мс.
rocket.push(150, -150) — тянет видимых противников в радиусе ${from('reach')} к снаряду, если сила меньше 0, и отталкивает, если больше: ${from('force')} единиц/с. Действует только в том шаге, где вызвана, поэтому нужна в on.tick или on.hold.

УСЛОВИЯ (только внутри on.tick, без else)
if (p.age >= 600) { … } — возраст снаряда в мс, ${from('after')}.
if (p.near(100)) p.burst() — видимый противник ближе ${from('radius')}. Внутри near ровно одна команда. near можно вложить в age, наоборот нельзя.

ЭНЕРГИЯ
Запас героя 100, растёт на 15 в секунду. Снаряд платит из своей энергии: 1 за каждые 30° поворота, 1 за 15 запросов nearest, incoming и near, 1 за каждые начатые 300 единиц скорости при stop, 4 за burst, 1 за каждые начатые 20 единиц радиуса field, 1 за каждые ${PUSH_UNITS} единиц пути, на которые push сдвинул противника. Быстрый снаряд поворачивает хуже: не больше ${GRIP} / скорость градусов/с.
Не больше ${MAX_OPS} команд, ${MAX_SHOTS} снарядов в полёте и 8192 символов.

ПРИМЕРЫ
${shown.map(name=>'// '+name+'\n'+samples.find(([n])=>n===name)![1]).join('\n\n')}

МОЯ ПРОГРАММА СЕЙЧАС
${source}
${error?'\nОШИБКА\n'+error+'\n':''}
Ответь одной полной программой и коротко объясни, как ей пользоваться. Что я хочу: `
}
