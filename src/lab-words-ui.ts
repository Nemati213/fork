import type {Program} from './lab.ts'
import {retell,scale,type Line} from './lab-words.ts'

// Draws the retelling. Every line remembers its commands, so the range can light it.
export function showWords(host:HTMLElement,program:Program){
  const make=(tag:string,text:string,name='')=>{
    const node=document.createElement(tag)
    node.textContent=text
    node.className=name
    return node
  }
  const line=({text,note,ops}:Line)=>{
    const node=make('li',text)
    node.dataset.ops=ops.join()
    if(note)node.append(make('small',note))
    return node
  }
  const top=host.scrollTop
  host.replaceChildren(...retell(program).map(({title,parts})=>{
    const chapter=document.createElement('section')
    chapter.append(make('h3',title))
    for(const {lead,lines} of parts){
      const list=make('ul','',lead?'under':'')
      list.append(...lines.map(line))
      if(lead)chapter.append(make('p',lead+':'))
      chapter.append(list)
    }
    return chapter
  }),make('p',scale,'labScale'))
  host.scrollTop=top
}
