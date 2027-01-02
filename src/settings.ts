import {assignable,defaults} from './controls.ts'

// What the player has set up for himself. Lives in this browser.
export const SETTINGS_KEY='fork:settings:1'
export type Settings={keys:string[],sound:boolean,volume:number}
const fresh=():Settings=>({keys:[...defaults],sound:true,volume:100})

// Every field is checked on its own, so one bad value does not cost the others.
export function readSettings(raw:string|null):Settings{
  const result=fresh()
  if(!raw||raw.length>2000)return result
  try{
    const {keys,sound,volume}=JSON.parse(raw)??{}
    // A list stored before the third button has one key less. Eleven keys cannot take all of these.
    if(Array.isArray(keys)&&keys.length===defaults.length-1)keys.push([...'EQRCXZTGVBNM'].map(k=>'Key'+k).find(k=>!keys.includes(k)))
    // Two actions on one key would leave the second one dead.
    if(Array.isArray(keys)&&keys.length===defaults.length&&new Set(keys).size===keys.length&&
      keys.every(k=>typeof k==='string'&&(k==='Mouse0'||assignable.test(k))))result.keys=keys
    if(typeof sound==='boolean')result.sound=sound
    if(Number.isInteger(volume)&&volume>=0&&volume<=100)result.volume=volume
  }catch{ /* unreadable settings are the standard ones */ }
  return result
}
export function loadSettings(){
  try{return readSettings(localStorage.getItem(SETTINGS_KEY))}
  catch{return fresh()}
}
export function storeSettings(settings:Settings){
  try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings))}catch{ /* private mode, they live until the page reloads */ }
}

// The button and the slider never contradict each other: a silent slider is a switched off
// sound, and sound that is switched on again can be heard.
export const switched=(s:Settings):Settings=>({...s,sound:!s.sound,volume:s.sound?s.volume:s.volume||100})
export const turned=(s:Settings,volume:number):Settings=>({...s,volume,sound:volume>0})
