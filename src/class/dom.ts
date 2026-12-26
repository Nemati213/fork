export const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
type Child=Node|string|number|null|undefined|false
type Props=Record<string,unknown>
// Every value from people goes in as text, never as markup.
export function h(tag:string,props:Props={},...children:Child[]){
  const node=document.createElement(tag)
  for(const [key,value] of Object.entries(props)){
    if(value===undefined||value===false||value===null)continue
    if(key.startsWith('on'))node.addEventListener(key.slice(2),value as EventListener)
    else if(key==='class')node.className=String(value)
    else node.setAttribute(key,value===true?'':String(value))
  }
  for(const child of children)if(child!==null&&child!==undefined&&child!==false)node.append(typeof child==='number'?String(child):child)
  return node
}
export function plural(n:number,one:string,few:string,many:string){
  const a=n%10,b=n%100
  return n+' '+(a===1&&b!==11?one:a>1&&a<5&&(b<12||b>14)?few:many)
}
export function ago(time:number|null){
  if(!time)return 'ещё не заходили'
  const m=Math.floor((Date.now()-time)/60000)
  if(m<1)return 'только что'
  if(m<60)return plural(m,'минуту','минуты','минут')+' назад'
  if(m<1440)return plural(Math.floor(m/60),'час','часа','часов')+' назад'
  return new Date(time).toLocaleDateString('ru',{day:'numeric',month:'long'})
}
export function stars(n:number){
  const row=h('span',{class:'stars','aria-label':plural(n,'звезда','звезды','звёзд')+' из 3',role:'img'})
  for(let i=0;i<3;i++)row.append(h('i',{class:i<n?'on':''}))
  return row
}
export const store={
  get(key:string){try{return localStorage.getItem(key)}catch{return null}},
  set(key:string,value:string){try{localStorage.setItem(key,value)}catch{ /* private mode */ }}
}
