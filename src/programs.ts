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
    // One bad entry must not cost the player the others. A name taken by a new
    // built-in example gets a number.
    const taken=new Set(samples.map(([n])=>n.toLowerCase())),kept:Saved[]=[]
    for(const p of Array.isArray(saved)?saved:[]){
      if(!p||!named(p.name)||!short(p.source)||kept.length>=PROGRAM_LIMIT)continue
      let name=p.name
      for(let n=2;taken.has(name.toLowerCase());n++)name=p.name.slice(0,NAME_LIMIT-4).trim()+' '+n
      taken.add(name.toLowerCase())
      kept.push({name,source:p.source})
    }
    return {saved:kept,working:short(working)?working:'',draft:short(draft)?draft:''}
  }catch{return empty}
}
export function loadShelf(){
  try{return readShelf(localStorage.getItem(PROGRAMS_KEY))}
  catch{return readShelf(null)}
}
export function storeShelf(shelf:Shelf){
  try{
    // Never replace good programs with something the next visit cannot read. A text
    // over the limit cannot run anyway, so only the draft stays out.
    const text=JSON.stringify({...shelf,draft:short(shelf.draft)?shelf.draft:''})
    if(readShelf(text).saved.length!==shelf.saved.length)return 'Не удалось сохранить: список программ слишком большой.'
    localStorage.setItem(PROGRAMS_KEY,text)
    return ''
  }catch{return 'Браузер не разрешил сохранить программу.'}
}
// Another tab may have changed the list, so edit the stored one and not a copy.
export function keep(shelf:Shelf,name:string,source:string){
  const title=name.trim(),same=(n:string)=>n.toLowerCase()===title.toLowerCase()
  if(!named(title))return 'Название от 1 до '+NAME_LIMIT+' знаков.'
  if(!short(source))return 'Программа длиннее 8192 символов.'
  if(samples.some(([n])=>same(n)))return 'Так называется готовый пример. Выберите другое название.'
  const old=shelf.saved.find(p=>same(p.name))
  if(old){old.name=title;old.source=source;return ''}
  if(shelf.saved.length>=PROGRAM_LIMIT)return 'Можно хранить до '+PROGRAM_LIMIT+' программ. Удалите ненужную.'
  shelf.saved.push({name:title,source})
  return ''
}
