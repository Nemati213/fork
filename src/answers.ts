import type {Program} from './lab.ts'

// Prefer the defining action of a hybrid (a drone can also steer and stop).
export function kind({ops}:Program){
  if(ops.some(o=>o.op==='jump'))return 'jump'
  if(ops.some(o=>o.op==='field'||o.op==='turn'&&o.incoming))return 'shield'
  if(ops.some(o=>o.op==='shoot'))return 'drone'
  if(ops.some(o=>o.op==='push'||o.op==='stop'&&!ops.some(l=>l.op==='launch'&&l.handle===o.handle)||o.op==='burst'&&o.event==='tick'))return 'mine'
  if(ops.some(o=>o.event==='hit'))return 'hit'
  if(ops.some(o=>o.op==='turn'&&o.nearest))return 'homing'
  if(ops.some(o=>o.op==='turn'&&!o.home))return 'cursor'
  return 'direct'
}

// probe/answers.mjs, 48 starts both ways. Points out of 100, draws count half.
// The sniper is good against almost everyone, so he is named only where nothing else is.
export const choices={
  homing:['Зеркальный щит','Воронка'], // 95/73. Guided shots fly into the mirror.
  cursor:['Зеркальный щит','Воронка','Самонаведение'], // 98/96/88. Catch the rocket before it splits.
  mine:['Снайпер','Воронка','Самонаведение'], // 91/77/63. Shoot the trap setter from outside the pull.
  shield:['Воронка','Зеркальный щит','Дрон-стрелок'], // 95/83/81. A field cannot block the pull.
  drone:['Снайпер','Воронка','Самонаведение'], // 98/97/91. Attack the owner while the drone sets up.
  direct:['Воронка','Зеркальный щит','Самонаведение'], // 85/83/80. Displace a shooter or send his round back.
  hit:['Зеркальный щит','Воронка','Самонаведение'], // 100/98/97. A reflection cancels hit effects.
  jump:['Зеркальный щит','Самонаведение','Воронка'] // 100/100/99. Reflect the follow-up or track the landing.
}

export function answers(program:Program){
  return choices[kind(program)]
}
