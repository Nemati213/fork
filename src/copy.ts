// A page opened by a neighbour's IP is not a secure context and has no clipboard API.
// The spare text area sits in host, outside an open dialog it could not be selected.
export async function copyText(words:string,host:HTMLElement){
  const old=()=>{
    const area=document.createElement('textarea')
    area.value=words
    host.append(area)
    area.select()
    const done=document.execCommand('copy')
    area.remove()
    return done
  }
  return await(navigator.clipboard?.writeText(words).then(()=>true,old)??old())
}
