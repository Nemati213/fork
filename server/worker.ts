import {parentPort} from 'node:worker_threads'
import {grade} from '../src/challenge.ts'
import {challenges} from '../src/challenges.ts'
import {checkSolvable,TaskError} from '../src/custom.ts'
import type {Check} from './grader.ts'

const tasks=new Map(challenges.map(t=>[t.id,t]))
parentPort!.on('message',({source,task,solvable}:Check)=>{
  const challenge=typeof task==='string'?tasks.get(task)!:task
  try{parentPort!.postMessage({report:solvable?checkSolvable(challenge,source):grade(source,challenge)})}
  catch(e){
    if(!(e instanceof TaskError))throw e
    parentPort!.postMessage({refused:e.message})
  }
})
