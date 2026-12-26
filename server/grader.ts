import {Worker} from 'node:worker_threads'
import type {Challenge,Report} from '../src/challenge.ts'
import {Failure} from './validation.ts'

// Course tasks travel by ID, tasks made by a school travel whole.
export type Check={source:string,task:string|Challenge,solvable?:boolean}
export type Answer={report?:Report,refused?:string}
type Job=Check & {resolve:(r:Report)=>void,reject:(e:Error)=>void}
// A full class of 40 can submit at the same time.
const capacity=64
const busy=()=>new Failure(503,'busy','Очередь проверок занята. Попробуйте позже')

export function grader(url=new URL('./worker.ts',import.meta.url)){
  const queue:Job[]=[]
  let worker:Worker|undefined,current:Job|undefined,timer:ReturnType<typeof setTimeout>
  function stop(){
    const old=worker
    worker=undefined
    if(old)void old.terminate()
  }
  function failed(w:Worker,error:Error){
    if(w!==worker)return
    clearTimeout(timer)
    stop()
    current?.reject(error)
    current=undefined
    next()
  }
  function spawn(){
    const w=new Worker(url)
    w.on('message',({report,refused}:Answer)=>{
      if(w!==worker)return
      clearTimeout(timer)
      if(report)current!.resolve(report)
      else current!.reject(new Failure(400,'invalid',refused!))
      current=undefined
      next()
    })
    w.on('error',(e:Error)=>failed(w,e))
    w.on('exit',()=>failed(w,new Error('Проверка прервана')))
    return w
  }
  function next(){
    if(current||!queue.length)return
    const job=queue.shift()!
    try{
      const w=worker??=spawn()
      current=job
      timer=setTimeout(()=>failed(w,new Failure(503,'timeout','Проверка заняла больше 3 секунд')),3000)
      w.postMessage({source:job.source,task:job.task,solvable:job.solvable})
    }catch{
      clearTimeout(timer)
      stop()
      current=undefined
      job.reject(new Error('Не удалось запустить проверку'))
      next()
    }
  }
  function grade(source:string,task:string|Challenge,solvable=false){
    if(queue.length>=capacity)throw busy()
    return new Promise<Report>((resolve,reject)=>{
      queue.push({source,task,solvable,resolve,reject})
      next()
    })
  }
  function close(){
    clearTimeout(timer)
    stop()
    current?.reject(busy())
    for(const job of queue.splice(0))job.reject(busy())
    current=undefined
  }
  return {grade,close}
}
