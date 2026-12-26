// Дополнительная проверка в Chromium. Playwright нужен только для этого файла.
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { compile } from './core.mjs'
const { chromium }=createRequire(import.meta.url)('playwright')
const moduleText=readFileSync(new URL('./core.mjs',import.meta.url),'utf8')
const moduleUrl='data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64')
const config=readFileSync(new URL('./loadout.json',import.meta.url),'utf8')
const cases=[]
for(let count=1;count<=9;count++)for(let total=9;total<=60;total++){
 for(const [dx,dy,dash,press] of [[1,0,false,true],[1,1,true,true],[0,-1,false,false],[0,0,false,true]]){
   cases.push([{count,total},{dx,dy,dash,press}])
 }
}
const initial={energy:500,active:0,cool:0}
const expected=cases.map(([params,keys])=>compile(config,params)(initial,keys))
const browser=await chromium.launch({executablePath:process.env.CHROME || undefined,headless:true})
try {
 const page=await browser.newPage({offline:true})
 const actual=await page.evaluate(async({moduleUrl,config,initial,cases})=>{
   const {compile}=await import(moduleUrl)
   return cases.map(([params,keys])=>compile(config,params)(initial,keys))
 },{moduleUrl,config,initial,cases})
 assert.deepEqual(actual,expected)
 console.log('Matching single-step outputs:',actual.length,'| Node',process.version,'| Chromium',browser.version())
}finally{await browser.close()}
