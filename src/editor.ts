import {EditorView,lineNumbers,highlightActiveLine,keymap,drawSelection} from '@codemirror/view'
import {EditorState} from '@codemirror/state'
import {defaultKeymap,history,historyKeymap,indentWithTab} from '@codemirror/commands'
import {javascript} from '@codemirror/lang-javascript'
import {HighlightStyle,syntaxHighlighting,bracketMatching} from '@codemirror/language'
import {autocompletion,closeBrackets,type CompletionContext} from '@codemirror/autocomplete'
import {tags} from '@lezer/highlight'

function complete(ctx:CompletionContext){
  const token=ctx.matchBefore(/[\w.]+/)
  if(!token&&!ctx.explicit)return null
  const source=ctx.state.doc.toString()
  const names=Array.from(source.matchAll(/\blet\s+(\w+(?:\s*,\s*\w+)*)/g),m=>m[1].split(/\s*,\s*/)).flat()
  const params=Array.from(source.matchAll(/on\.tick\s*\(\s*(?:["'](?:Space|LMB)["']\s*,\s*)?\(?\s*(\w+)/g),m=>m[1])
  const entries=['on.press','on.hold','on.release','on.tick','projectile.create','input.cursor','self.dash','speed','energy',
    ...params.flatMap(p=>[p+'.age',p+'.near']),
    ...new Set([...names,...params].flatMap(n=>['turnToward','split','stop','nearest','incoming','burst','shoot','field'].map(key=>n+'.'+key)))]
  return {from:token?.from??ctx.pos,options:entries.map(label=>({label,type:label.includes('.')?'method':'property'}))}
}
const syntax=HighlightStyle.define([
  {tag:tags.keyword,color:'#c099ff'},{tag:tags.string,color:'#99e4ba'},
  {tag:tags.number,color:'#ffc176'},{tag:tags.comment,color:'#8295b4'},
  {tag:tags.propertyName,color:'#74d7ec'},{tag:tags.variableName,color:'#9ec6ff'},
  {tag:tags.operator,color:'#eea3d8'}
])

export function codeEditor(parent:HTMLElement,doc:string,run:()=>void,change:(source:string)=>void,readOnly=false){
  return new EditorView({
    parent,doc,
    extensions:[
      lineNumbers(),highlightActiveLine(),history(),bracketMatching(),drawSelection(),
      EditorState.tabSize.of(2),EditorState.readOnly.of(readOnly),javascript(),syntaxHighlighting(syntax),closeBrackets(),
      autocompletion({override:[complete]}),
      keymap.of([{key:'Mod-Enter',run:()=>{run();return true}},...defaultKeymap,...historyKeymap,indentWithTab]),
      EditorView.contentAttributes.of({'aria-label':'Код способности JavaScript'}),
      EditorView.lineWrapping,
      EditorView.updateListener.of(update=>{if(update.docChanged)change(update.state.doc.toString())})
    ]
  })
}
