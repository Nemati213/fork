// One law of the fight that changes for a single round. It holds for everybody, so a kit
// that was weak a minute ago may suddenly be the right one.
export const rules={
  rubber:{name:'Резина',about:'Все снаряды отскакивают от стен ещё два раза.'},
  flow:{name:'Прилив',about:'Энергия восстанавливается вдвое быстрее.'},
  glass:{name:'Стекло',about:'Любое попадание наносит двойной урон.'},
  thirst:{name:'Жажда',about:'Половина нанесённого урона возвращается здоровьем.'},
  wind:{name:'Попутный ветер',about:'Навык заряжается вдвое быстрее.'}
}
export type Rule=keyof typeof rules
// Never the same one twice in a row.
export function nextRule(last?:Rule,random=Math.random):Rule{
  const list=(Object.keys(rules) as Rule[]).filter(r=>r!==last)
  return list[Math.floor(random()*list.length)]
}
