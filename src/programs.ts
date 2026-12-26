import {samples} from './lab-compiler.ts'

export const PROGRAMS_KEY='fork:lab:1',PROGRAM_LIMIT=12,NAME_LIMIT=24
export type Saved={name:string,source:string}
export type Shelf={saved:Saved[],working:string,draft:string}
const short=(s:unknown):s is string=>typeof s==='string'&&s.length<=8192
const named=(s:unknown):s is string=>typeof s==='string'&&!!s.trim()&&s===s.trim()&&s.length<=NAME_LIMIT

// Programs are plain text here. The compiler checks them again before any use.
export function readShelf(raw:string|null):Shelf{
  const empty={saved:[],working:'',draft:''}
  if(!raw||raw.length>250000)return empty
  try{
    const {saved,working,draft}=JSON.parse(raw)
    if(!Array.isArray(saved)||saved.length>PROGRAM_LIMIT||!saved.every(p=>p&&named(p.name)&&short(p.source)))return empty
    const names=[...samples.map(([n])=>n),...saved.map(p=>p.name)].map(n=>n.toLowerCase())
    if(new Set(names).size!==names.length)return empty
    return {saved:saved.map(({name,source})=>({name,source})),working:short(working)?working:'',draft:short(draft)?draft:''}
  }catch{return empty}
}
export function loadShelf(){
  try{return readShelf(localStorage.getItem(PROGRAMS_KEY))}
  catch{return readShelf(null)}
}
export function storeShelf(shelf:Shelf){
  try{
    localStorage.setItem(PROGRAMS_KEY,JSON.stringify(shelf))
    return ''
  }catch{return 'Браузер не разрешил сохранить программу.'}
}
// Another tab may have changed the list, so edit the stored one and not a copy.
export function keep(shelf:Shelf,name:string,source:string){
  const title=name.trim(),same=(n:string)=>n.toLowerCase()===title.toLowerCase()
  if(!named(title))return 'Название от 1 до '+NAME_LIMIT+' знаков.'
  if(samples.some(([n])=>same(n)))return 'Так называется готовый пример. Выберите другое название.'
  const old=shelf.saved.find(p=>same(p.name))
  if(old){old.name=title;old.source=source;return ''}
  if(shelf.saved.length>=PROGRAM_LIMIT)return 'Можно хранить до '+PROGRAM_LIMIT+' программ. Удалите ненужную.'
  shelf.saved.push({name:title,source})
  return ''
}
