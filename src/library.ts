import {examples, validKit, type Kit} from './abilities.ts'
export const LIBRARY_KEY='fork:workshop:1'
export const LIMIT=12
export function readLibrary(raw:string|null){
  const empty={selected:0,saved:[] as Kit[]}
  if(!raw||raw.length>32000)return empty
  try{
    const {saved,selected}=JSON.parse(raw)
    if(!Array.isArray(saved)||saved.length>LIMIT||!saved.every(validKit))return empty
    const names=[...examples,...saved].map(k=>k.name.toLowerCase())
    if(new Set(names).size!==names.length)return empty
    return {selected:Number.isInteger(selected)&&selected>=0&&selected<names.length?selected:0,saved:saved as Kit[]}
  }catch{return empty}
}
export function load(){
  try{return readLibrary(localStorage.getItem(LIBRARY_KEY))}
  catch{return readLibrary(null)}
}
export function persist(saved:Kit[],selected:number,previous:Kit[]){
  try{
    // A second tab may have saved a kit while this editor was open.
    if(JSON.stringify(load().saved)!==JSON.stringify(previous))return 'Сборки изменились в другой вкладке. Откройте мастерскую заново.'
    const data=JSON.stringify({saved,selected})
    if(readLibrary(data).saved.length!==saved.length)return 'Проверьте название и параметры сборки.'
    localStorage.setItem(LIBRARY_KEY,data)
    return ''
  }catch{return 'Браузер не разрешил изменить библиотеку.'}
}
