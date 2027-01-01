// Is the ladder still in order? Every rung plays the duels of the Lab against the rivals of
// the bots. About half a minute. Run it after a change of the rules or of a sample:
//   node probe/ladder.mjs
import {compile,rivals,samples} from '../src/lab-compiler.ts'
import {Sparring,share} from '../src/sparring.ts'
import {rungs} from '../src/ladder.ts'

const pool=rivals()
let last=-1
for(const [i,{name,source}] of rungs.entries()){
  const s=new Sparring(compile(source??samples.find(([n])=>n===name)[1]),pool)
  while(!s.finished)s.next()
  const {wins,dealt,taken}=share(s.sum)
  console.log(String(i+1).padStart(2),String(wins).padStart(3)+'%',dealt+':'+taken,name,wins<last?'← слабее предыдущего':'')
  last=wins
}
