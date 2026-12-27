import type {Program} from './lab.ts'

// Prefer the defining action of a hybrid (a drone can also steer and stop).
export function kind({ops}:Program){
  if(ops.some(o=>o.op==='jump'))return 'jump'
  if(ops.some(o=>o.op==='field'||o.op==='turn'&&o.incoming))return 'shield'
  if(ops.some(o=>o.op==='shoot'))return 'drone'
  if(ops.some(o=>o.op==='push'||o.op==='stop'||o.op==='burst'&&o.event==='tick'))return 'mine'
  if(ops.some(o=>o.event==='hit'))return 'hit'
  if(ops.some(o=>o.op==='turn'&&o.nearest))return 'homing'
  if(ops.some(o=>o.op==='turn'&&!o.home))return 'cursor'
  return 'direct'
}

// probe/answers.mjs, 48 starts both ways. Points out of 100, draws count half.
export const choices={
  homing:['Зеркальный щит','Воронка'], // 95/73. Guided shots fly into the mirror.
  cursor:['Зеркальный щит','Воронка','Самонаведение'], // 98/96/88. Catch the rocket before it splits.
  mine:['Воронка','Самонаведение','Зеркальный щит'], // 77/63/63. Pull the trap setter out of cover.
  shield:['Воронка','Зеркальный щит','Дрон-стрелок'], // 95/83/81. A field cannot block the pull.
  drone:['Воронка','Самонаведение','Узкий веер'], // 97/91/89. Attack the owner while the drone sets up.
  direct:['Воронка','Самонаведение','Узкий веер'], // 98/95/92. Displace a shooter who cannot steer.
  hit:['Зеркальный щит','Воронка','Самонаведение'], // 100/98/97. A reflection cancels hit effects.
  jump:['Зеркальный щит','Самонаведение','Воронка'] // 100/100/99. Reflect the follow-up or track the landing.
}

export function answers(program:Program){
  return choices[kind(program)]
}
