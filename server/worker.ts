import {parentPort} from 'node:worker_threads'
import {grade} from '../src/challenge.ts'
import {challenges} from '../src/challenges.ts'

const tasks=new Map(challenges.map(t=>[t.id,t]))
parentPort!.on('message',({source,task}:{source:string,task:string})=>{
  parentPort!.postMessage(grade(source,tasks.get(task)!))
})
