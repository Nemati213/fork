// node probe/duels.mjs [seed] [validation repeats per map] [mutants per generation]
import {Worker,isMainThread,parentPort} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {once} from 'node:events'
import {create,labState,step,REGEN} from '../src/world.ts'
import {kits,examples,shotCost,abilityCost,validKit,HZ} from '../src/abilities.ts'
import {angle,distance,along,obstruction,valid,contact} from '../src/map.ts'
import {readProgram,actionCost,BOUNCE_COST,VERSION} from '../src/lab.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {print} from '../src/lab-blocks.ts'

const [seed=2712,repeats=5,batch=28]=process.argv.slice(2).map(Number)
if(![seed,repeats,batch].every(Number.isSafeInteger)||repeats<1||batch<1)throw Error('Use integer seed, repeats >= 1 and batch >= 1')
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
function random(s){
  // Mulberry32 keeps nearby scenario seeds from choosing similar pilots.
  return ()=>{
    s=(s+0x6d2b79f5)|0
    let x=Math.imul(s^s>>>15,1|s)
    x^=x+Math.imul(x^x>>>7,61|x)
    return ((x^x>>>14)>>>0)/2**32
  }
}
const pick=(rng,a)=>a[Math.floor(rng()*a.length)]
const point=([x,y])=>({x,y})

// Open, against a wall, across a block. Last two points are the hiding spots.
const train=[
  [[-214,50],[211,-31]],
  [[-308,-121],[-151,-122]],
  [[286,21],[542,11],[310,-22],[525,-22]],
  [[-299,190],[252,138]]
]
const test=[
  [[-93,-80],[86,18]],
  [[-425,208],[-132,208]],
  [[-644,68],[-403,66],[-630,9],[-426,9]],
  [[-277,-22],[240,103]],
  [[-112,145],[299,205]],
  [[41,-185],[279,-197],[76,-242],[241,-242]]
]
// Standoff distance, lead, aim error, response delay (frames), dodge probability.
// Validation uses different tactics as well as different parameters.
const styles=[
  [['rush',50,.5,.13,12,.25],['kite',330,.75,.095,12,.72],
   ['orbit',175,.62,.11,12,.5],['peek',245,.65,.1,12,.55]],
  [['lunge',100,.72,.09,10,.4],['retreat',365,.53,.12,14,.9],
   ['weave',210,.82,.08,11,.65],['hide',280,.72,.09,13,.8]]
]
function scenario(map,held,s,i,j){
  const rng=random(s),[a,b,c,d]=map.map(point)
  if(![a,b,c,d].filter(Boolean).every(p=>valid(p)))throw Error(JSON.stringify(map))
  const seat=(start,cover,index)=>({start,cover,style:styles[held][index]??pick(rng,styles[held]),seed:Math.floor(rng()*2**32)})
  return [seat(a,c,i),seat(b,d,j)]
}

function pilot({kit,program},{style,seed,cover,start}){
  const [kind,range,lead,error,delay,dodge]=style,rng=random(seed)
  const ops=program?.ops??[],lmb=!!kit||ops.some(o=>o.key==='LMB')
  const cost=kit?shotCost(kit):actionCost(program,lmb?'LMB':'Space')
  const skill=kit?abilityCost(kit):actionCost(program,'Space')
  const speed=kit?.speed??(ops.find(o=>o.key==='LMB'&&o.op==='create')?.speed??540)/HZ
  const release=ops.some(o=>o.event==='release'&&o.key==='LMB')
  const history=[],side=rng()<.5?1:-1
  let last=-100,up=-10,walk=0,aim=0,dash=false,fire=false,cursor,still=false
  return (w,h,enemy)=>{
    const t=w.tick,p=h.p
    // The minimap shows all heroes. Outside the viewport use only a coarse bearing.
    const q=enemy.p,visible=Math.abs(p.x-q.x)<410&&Math.abs(p.y-q.y)<355
    const target=visible?q:{x:Math.round(q.x/60)*60,y:Math.round(q.y/60)*60}
    const threat=w.shots.some(s=>s.owner!==h.id&&distance(p,s.p)<350&&s.prev&&
      contact(s.p,{x:s.p.x+24*(s.p.x-s.prev.x),y:s.p.y+24*(s.p.y-s.prev.y)},p,p,49)<1)
    history.push({target,visible,threat})
    if(t%5===0){
      const seen=history[Math.max(0,t-delay)],old=history[Math.max(0,t-delay-5)]
      const b=seen.target,gap=distance(p,b),dir=angle(p,b),cycle=t%100
      const k=seen.visible&&old.visible&&distance(b,old.target)<32?lead*(delay+gap/speed)/5:0
      const predicted={x:b.x+k*(b.x-old.target.x),y:b.y+k*(b.y-old.target.y)}
      aim=angle(p,predicted)+error*(rng()+rng()-1)
      cursor=along(p,aim,Math.max(1,distance(p,predicted)))
      const blocked=obstruction(p,b,8)!==Infinity
      const evade=rng()<dodge&&seen.threat&&t>=delay
      const sign=kind==='weave'&&cycle<50?-side:side
      const radius=kind==='lunge'&&cycle<42?0:kind==='retreat'&&t-last<28?430:range
      walk=dir+sign*Math.atan2(kind==='rush'?28:125,gap-radius)
      still=false
      if(blocked)walk=dir+sign*1.12
      if(cover&&(kind==='peek'||kind==='hide')){
        const hide=kind==='peek'?cycle<45:t-last<36
        const goal=hide?cover:{x:start.x,y:start.y+80}
        walk=angle(p,goal)
        still=distance(p,goal)<12
      }
      if(evade){
        walk=dir+sign*Math.PI/2
        still=false
      }
      dash=!!(lmb&&skill&&!h.dashCool&&h.energy>=skill&&(evade||kit?.action==='orbit'&&gap<240))
      fire=!!(seen.visible&&!blocked&&t>=up+2&&t-last>=10&&h.energy>=cost&&(!kit||h.cool<=4))
      if(fire){
        last=t
        up=t+(release?Math.max(6,Math.min(55,Math.round(gap/speed)-6)):4)
      }
    }
    const key=x=>still||Math.abs(x)<.38?0:Math.sign(x)
    return {x:key(Math.cos(walk)),y:key(Math.sin(walk)),aim,cursor,
      fire:lmb&&(kit?fire:t<up),dash:lmb?dash:t<up}
  }
}

const arena=create(kits[0],'free',2)
let draws=0,timeouts=0,audit,checks=0
function duel(pair,seats,reversed=false){
  const w={...arena,codes:{},heroes:[],shots:[],queue:[],crates:[],gems:[]}
  const pilots=pair.map((load,i)=>{
    const p=seats[i].start
    w.heroes.push({...arena.heroes[i],p,prev:p,kit:load.kit??kits[0]})
    if(load.program)w.codes[i]=labState(load.program)
    return pilot(load,seats[i])
  })
  const [a,b]=w.heroes
  let budget=200
  while(!a.dead&&!b.dead&&w.tick<8*HZ){
    step(w,[pilots[0](w,a,b),pilots[1](w,b,a)])
    let total=a.energy+b.energy
    let check=total+a.hp+b.hp+a.p.x+a.p.y+b.p.x+b.p.y
    for(const s of w.shots){
      total+=s.power
      check+=s.p.x+s.p.y+s.aim+s.power
    }
    for(const e of w.queue)for(const s of e.packets)total+=s.power
    if(!Number.isFinite(check)||!(total<=budget+2*REGEN+1e-6))throw Error(JSON.stringify({pair,seats,t:w.tick,total,budget}))
    budget=total
  }
  if(reversed)return b.hp-a.hp
  if(!a.dead&&!b.dead)timeouts++
  // First death, otherwise remaining HP at eight seconds. Equal HP splits the point.
  if(a.hp===b.hp)draws++
  return a.hp-b.hp
}
function match(a,b,seats,verify){
  const first=duel([a,b],seats),second=duel([b,a],seats)
  // Swap IDs only, preserving positions, pilots and equipment.
  if(verify){
    const reversed=duel([b,a],[seats[1],seats[0]],true)
    if(reversed!==first)audit={a,b,seats,first,reversed}
  }
  return .5+(Math.sign(first)-Math.sign(second))/4
}

function program(name,source,genes){
  const ir=readProgram(compile(source))
  if(typeof ir==='string')throw Error(ir)
  return {name,program:ir,source,genes}
}
const ordinary=[...new Set([...kits,...examples])].map(kit=>({name:kit.name,kit}))
const stock=samples.map(([name,source])=>program(name,source))

// Mutate a volley, its fields and its tick handler together. Round-trip through
// the editor so every result can be pasted straight into Lab.
const choices={
  speed:[300,450,500,630,750,850,900,900],energy:[20,34,40,50,60,75,90,100],
  angle:[0,0,3,6,10,16,30,55],bounces:[0,0,0,1,2,4],force:[0,0,-200,-150,160,200],
  reach:[80,150,220],field:[0,0,0,20,40,80,110],mode:['absorb','reflect'],
  turn:[0,0,180,320],burst:[0,0,0,55,72,90,106],dash:[0,0,80,120]
}
function build(name,g){
  const {speed,angle,bounces,force,reach,field:size,mode,turn,burst,dash}=g
  const energy=Math.min(g.energy,(angle?50:100)-bounces*BOUNCE_COST)
  const ops=[]
  for(const a of angle?[-angle,angle]:[0]){
    const press={event:'press',key:'LMB',handle:a>0?'right':a?'left':'shot'}
    ops.push({...press,op:'create',speed,energy,angle:a,bounces})
    if(size)ops.push({...press,op:'field',size,mode})
  }
  const tick={event:'tick',handle:'p'}
  if(turn)ops.push({...tick,op:'turn',nearest:turn,rate:720})
  if(force)ops.push({...tick,op:'push',force,reach})
  if(burst)ops.push({...tick,op:'burst',near:burst})
  if(dash)ops.push({event:'press',key:'Space',handle:'self',op:'dash',direction:'move',range:dash})
  const ir=readProgram({version:VERSION,ops:ops.map(o=>({...o,line:1}))})
  if(typeof ir==='string')throw Error(ir)
  return program(name,print(ir.ops),g)
}
const base={speed:900,energy:100,angle:0,bounces:0,force:0,reach:220,field:0,mode:'reflect',turn:0,burst:0,dash:0}
const anchors=[
  ['Slug',{}],['Rapid',{energy:50,dash:80}],['Seek500',{speed:500,turn:320,energy:60}],
  ['Seek900',{turn:320,energy:60}],['Fuse',{burst:75,energy:60}],['Mirror',{field:80}],
  ['SeekerFuse',{turn:320,burst:75,energy:60}],
  ['Screen',{field:40,mode:'absorb',energy:60,turn:320}],['Pull',{turn:320,force:-200}],
  ['Banks',{angle:7,bounces:2,turn:320,force:-200,field:40}],
  ['Trap',{speed:850,energy:60,field:40,mode:'absorb',force:-200,turn:180}]
].map(([n,g])=>build(n,{...base,...g}))
// A legal workshop precision kit in addition to the seven stock kits.
const rail={kit:{...kits[0],name:'Rail',count:1,speed:26,power:50,cooldown:12,range:80},name:'Rail'}
if(!validKit(rail.kit))throw Error('Invalid kit')
const panel=[ordinary[0],rail,...anchors]
const rng=random(seed^0x1534cd),seen=new Set(anchors.map(x=>x.source))
function mutants(parents,n){
  const result=[]
  while(result.length<n){
    const g={...pick(rng,parents).genes},fresh=rng()<.25
    for(const [key,values] of Object.entries(choices))if(fresh||rng()<.22)g[key]=pick(rng,values)
    const m=build('M'+(seen.size-anchors.length+1),g)
    if(seen.has(m.source))continue
    seen.add(m.source)
    result.push(m)
  }
  return result
}

// Each style occupies each side twice. Cover pilots get a turn behind a block.
const pairs=[[0,1],[1,2],[3,0],[2,3],[2,0],[0,2],[1,3],[3,1]]
const trainCases=pairs.map(([a,b],k)=>scenario(train[k%4],0,seed+k,a,b))
const valCases=test.flatMap((m,i)=>list(repeats,j=>scenario(m,1,seed+1000003+i*repeats+j)))
const workers=[]
let duels=0
function interval(blocks,groups){
  const n=blocks.length
  const variance=mean(list(groups,i=>{
    const group=blocks.slice(i*n/groups,(i+1)*n/groups),mu=mean(group)
    return mean(group.map(x=>(x-mu)**2))/(group.length-1)
  }))
  return 1.96*Math.sqrt(variance/groups)
}

// Recheck a suspected counter independently with an editor source and fresh seeds.
export function challenge(source,opponent,first,count){
  const a=program('challenger',source),group=panel.filter(p=>opponent==='*'||p.name===opponent)
  if(!group.length||!Number.isInteger(count)||count<2)throw Error('Use a panel opponent or * and >=2 seeds per start')
  const cases=test.flatMap((m,i)=>list(count,j=>scenario(m,1,first+i*count+j)))
  const row=group.map(b=>cases.map(seats=>match(a,b,seats)))
  const blocks=cases.map((_,k)=>mean(row.map(r=>r[k])))
  const rates=Object.fromEntries(group.map((b,i)=>[b.name,mean(row[i])]))
  return {rates,duels:2*blocks.length*group.length,score:mean(blocks),ci:interval(blocks,test.length)}
}

async function rank(roster,held){
  const cases=held?valCases:trainCases,n=cases.length,jobs=[]
  const scores=roster.map(()=>panel.map(()=>Array(n).fill(.5)))
  // A panel duel contributes to both rows. Keep mirror matches for a common denominator.
  for(const [i,a] of roster.entries())for(const [j,b] of panel.entries()){
    if(panel.indexOf(a)>j)continue
    for(let k=0;k<n;k+=4)jobs.push({i,j,k,a,b,held})
  }
  await Promise.all(workers.map(async worker=>{
    while(jobs.length){
      const job=jobs.pop(),{i,j,k,a,b}=job
      worker.postMessage(job)
      const [{values,tied,limit,issue}]=await once(worker,'message')
      if(issue&&!audit)console.log('ID mismatch',JSON.stringify(issue))
      audit??=issue
      if(!k)checks++
      draws+=tied
      timeouts+=limit
      duels+=2*values.length
      values.forEach((v,l)=>{
        scores[i][j][k+l]=v
        if(panel.includes(a))scores[roster.indexOf(b)][panel.indexOf(a)][k+l]=1-v
      })
    }
  }))
  return roster.map((load,i)=>{
    const row=scores[i],rates=row.map(mean)
    // Cluster by scenario, keeping the swap and every opponent together.
    const blocks=list(n,k=>mean(row.map(r=>r[k])))
    const score=mean(blocks),ci=interval(blocks,held&&repeats>1?test.length:1)
    return {load,score,ci,rates}
  }).sort((a,b)=>b.score-a.score)
}

async function main(){
  const time=()=>Math.round(performance.now()/1000)+'s'
  console.log({seed,repeats,batch,workers:workers.length,training:trainCases.length,validation:valCases.length})
  const pool=[...new Set([...panel,...ordinary,...stock])]
  let parents=anchors,results=[]
  for(let gen=0;gen<3;gen++){
    const next=mutants(parents,batch)
    results.push(...await rank(gen?next:[...pool,...next],false))
    results.sort((a,b)=>b.score-a.score)
    parents=results.filter(r=>r.load.genes).slice(0,10).map(r=>r.load)
    console.log(time(),duels,parents.map(p=>p.name).join(' '))
  }
  const features=['angle','bounces','force','field']
  const mutantsOnly=results.filter(r=>!pool.includes(r.load))
  console.log('Mutants by feature',features.map(k=>[k,mutantsOnly.filter(r=>r.load.genes[k]).length]),
    'all four',mutantsOnly.filter(r=>features.every(k=>r.load.genes[k])).length)
  const top=mutantsOnly.slice(0,10)
  const leaders=features.flatMap(key=>
    results.filter(r=>r.load.genes?.[key]).slice(0,2))
  const finalists=[...new Set([...pool,...[...top,...leaders].map(r=>r.load)])]
  console.log('Search',duels,{draws,timeouts})
  const searched=duels
  draws=timeouts=0
  const validation=await rank(finalists,true)
  console.log(time(),duels,'duels',results.length,'entrants',finalists.length,'validated',
    {heldOut:duels-searched,perEntry:2*panel.length*valCases.length,draws,timeouts})
  console.log(checks,'extra ID checks, mismatch:',!!audit)
  console.log('Score %, 95% lower/upper, opponent scores:',panel.map(p=>p.name).join(' '))
  const pct=x=>(100*x).toFixed(1)
  for(const {load,score,ci,rates} of validation)
    console.log(load.name,pct(score),pct(score-ci),pct(score+ci),rates.map(pct).join(' '),
      load.genes?features.filter(k=>load.genes[k]).join('+'):'')
  for(const {load} of validation.filter(r=>r.load.program).slice(0,8))
    console.log(load.name+'\n'+load.source)
}
if(isMainThread&&import.meta.main){
  for(let i=0;i<Math.min(10,availableParallelism());i++)workers.push(new Worker(new URL(import.meta.url),{argv:process.argv.slice(2)}))
  try{await main()}finally{await Promise.all(workers.map(w=>w.terminate()))}
}else if(!isMainThread)parentPort.on('message',({a,b,k,held})=>{
  const cases=held?valCases:trainCases
  draws=timeouts=0
  audit=undefined
  const values=cases.slice(k,k+4).map((s,i)=>match(a,b,s,k+i===0))
  parentPort.postMessage({values,tied:draws,limit:timeouts,issue:audit})
})

