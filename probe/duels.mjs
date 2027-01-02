// node probe/duels.mjs [seed] [validation repeats per map] [mutants per generation] [--variety|--no-jump|--jump|--charge|--third]
// --third gives the strongest programs an action on the third button and compares them with themselves.
// --jump searches the additional candidates only. Combine with the same seed --no-jump.
// Recheck named anchors on identical panels across balance changes:
// node probe/duels.mjs 90131 32 --fixed PullShort PullVenom Siphon Pull60
import {Worker,isMainThread,parentPort} from 'node:worker_threads'
import {availableParallelism} from 'node:os'
import {once} from 'node:events'
import {create,labState,step,REGEN} from '../src/world.ts'
import {kits,examples,shotCost,abilityCost,validKit,HZ} from '../src/abilities.ts'
import {angle,distance,along,obstruction,valid,contact} from '../src/map.ts'
import {readProgram,actionCost,BOUNCE_COST,VERSION,slowCost} from '../src/lab.ts'
import {compile,samples} from '../src/lab-compiler.ts'
import {attach,jumper,pearl,tactics} from './jump-pilot.mjs'
import {print} from '../src/lab-blocks.ts'

const fixed=process.argv[4]==='--fixed'?process.argv.slice(5):undefined
const jumps=process.argv[5]==='--jump',control=process.argv[5]==='--no-jump'
const variety=!fixed&&process.argv[5]==='--variety',thirds=!fixed&&process.argv[5]==='--third'
const charges=!fixed&&process.argv.includes('--charge')
const [seed=2712,repeats=3,batch=20]=process.argv.slice(2,fixed?4:5).filter(x=>x!=='--charge').map(Number)
if(jumps&&batch<4)throw Error('Use at least four mutants per generation with --jump')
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

function pilot({kit,program,jump,charge,third},{style,seed,cover,start}){
  const [kind,range,lead,error,delay,dodge]=style,rng=random(seed)
  const ops=program?.ops??[],lmb=!!kit||ops.some(o=>o.key==='LMB')
  const cost=kit?shotCost(kit):actionCost(program,lmb?'LMB':'Space')
  const skill=kit?abilityCost(kit):actionCost(program,'Space')
  const speed=kit?.speed??(ops.find(o=>o.op==='launch')?.speed??ops.find(o=>o.key==='LMB'&&o.op==='create')?.speed??540)/HZ
  const release=!jump&&ops.some(o=>o.event==='release'&&o.key==='LMB')
  const history=[],side=rng()<.5?1:-1
  const play=jump&&jumper(jump,side,cost)
  let seen
  let last=-100,up=-10,walk=0,aim=0,dash=false,fire=false,cursor,still=false,pressed=-100
  const price=third&&actionCost(program,'E')
  return (w,h,enemy)=>{
    const t=w.tick,p=h.p
    // The minimap shows all heroes. Outside the viewport use only a coarse bearing.
    const q=enemy.p,visible=Math.abs(p.x-q.x)<410&&Math.abs(p.y-q.y)<355
    const target=visible?q:{x:Math.round(q.x/60)*60,y:Math.round(q.y/60)*60}
    const threat=w.shots.some(s=>s.owner!==h.id&&distance(p,s.p)<350&&s.prev&&
      contact(s.p,{x:s.p.x+24*(s.p.x-s.prev.x),y:s.p.y+24*(s.p.y-s.prev.y)},p,p,49)<1)
    history.push({target,visible,threat})
    if(t%5===0){
      seen=history[Math.max(0,t-delay)]
      const old=history[Math.max(0,t-delay-5)]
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
        up=t+(charge?charge.hold+1:release?Math.max(6,Math.min(55,Math.round(gap/speed)-6)):4)
      }
      // No random number here, or every other pilot would change with it.
      if(third&&t>=pressed+30&&h.energy>=price&&(third.when==='threat'?seen.threat&&t>=delay:
        seen.visible&&!blocked&&(third.when==='close'?gap<190:t-last>=5)))pressed=t
    }
    const key=x=>still||charge?.wait&&t<up||Math.abs(x)<.38?0:Math.sign(x)
    const input={x:key(Math.cos(walk)),y:key(Math.sin(walk)),aim,cursor,
      fire:lmb&&(kit?fire:t<up),dash:lmb?dash:t<up,...(third&&t<pressed+4&&{extra:true})}
    return play?play(w,h,seen,input,input.fire):input
  }
}

const arena=create(kits[0],'free',2)
let draws=0,timeouts=0,audit,checks=0,stats
// Durations are maxima of uninterrupted runs in frames. Pilots can spend
// their own energy too; use the passive walk for drain in isolation.
const dashCost=abilityCost(kits[0])
const counters=()=>({slow:0,zero:0,low:0,belowDash:0,slowed:0,frames:0,empty:0,jumps:0,cross:0,used:0,draws:0,timeouts:0})
function duel(pair,seats,reversed=false,watch=-1,escape){
  const w={...arena,codes:{},heroes:[],shots:[],queue:[],crates:[],gems:[]}
  const pilots=pair.map((load,i)=>{
    const p=seats[i].start
    w.heroes.push({...arena.heroes[i],p,prev:p,kit:load.kit??kits[0]})
    if(load.program)w.codes[i]=labState(load.program)
    return escape?.[i]??pilot(load,seats[i])
  })
  const [a,b]=w.heroes
  const victim=w.heroes[1-watch]
  let used=false
  let budget=a.energy+b.energy,slow=0,zero=0,low=0,belowDash=0
  while(!a.dead&&!b.dead&&w.tick<(escape?3.5:8)*HZ){
    // Both wallets together: drain is a transfer, never an allowance.
    // Also check wallets alone so a vanished projectile can't hide a refund.
    const wallets=Math.min(100,a.energy+REGEN)+Math.min(100,b.energy+REGEN)
    budget+=wallets-(a.energy+b.energy)
    const inputs=[pilots[0](w,a,b),pilots[1](w,b,a)]
    // On a hold without a dash the only debit to the hero is a real transfer.
    const charging=!used&&pair[watch]?.charge&&inputs[watch].fire&&w.codes[watch].down&&!inputs[watch].dash
    const before=charging&&w.codes[watch].used
    step(w,inputs)
    if(charging&&w.codes[watch].used>before){stats.used++;used=true}
    let total=a.energy+b.energy
    if(total>wallets+1e-6||a.energy<0||b.energy<0||a.energy>100||b.energy>100)throw Error('Invalid energy transfer at '+w.tick)
    let check=total+a.hp+b.hp+a.p.x+a.p.y+b.p.x+b.p.y
    for(const s of w.shots){
      total+=s.power
      check+=s.p.x+s.p.y+s.aim+s.power
    }
    for(const e of w.queue)for(const s of e.packets)total+=s.power
    if(!Number.isFinite(check)||!(total<=budget+1e-6))throw Error(JSON.stringify({pair,seats,t:w.tick,total,budget}))
    budget=total
    if(victim){
      for(const e of w.effects)if(e.id===watch&&e.kind==='jump'){
        stats.jumps++
        if(!used)stats.used++
        used=true
        if(obstruction(e.p,e.end,0)!==Infinity)stats.cross++
      }
      stats.frames++
      if(victim.slow)stats.slowed++
      if(!victim.energy)stats.empty++
      stats.slow=Math.max(stats.slow,slow=victim.slow?slow+1:0)
      stats.zero=Math.max(stats.zero,zero=victim.energy===0?zero+1:0)
      stats.low=Math.max(stats.low,low=victim.energy<10?low+1:0)
      stats.belowDash=Math.max(stats.belowDash,belowDash=victim.energy<dashCost?belowDash+1:0)
    }
  }
  if(escape)return {hp:victim.hp,energy:victim.energy,steps:w.tick,travel:Math.round(victim.p.x-seats[1].start.x)}
  if(reversed)return b.hp-a.hp
  if(stats&&victim){
    if(!a.dead&&!b.dead)stats.timeouts++
    if(a.hp===b.hp)stats.draws++
  }
  if(!a.dead&&!b.dead)timeouts++
  // First death, otherwise remaining HP at eight seconds. Equal HP splits the point.
  if(a.hp===b.hp)draws++
  return a.hp-b.hp
}
function match(a,b,seats,verify){
  const first=duel([a,b],seats,false,stats?0:-1),second=duel([b,a],seats,false,stats?1:-1)
  // Swap IDs only, preserving positions, pilots and equipment.
  if(verify){
    const reversed=duel([b,a],[seats[1],seats[0]],true)
    if(reversed!==first)audit={a,b,seats,first,reversed}
  }
  return .5+(Math.sign(first)-Math.sign(second))/4
}

// Unobstructed lane, full HP and energy. Chase and aim straight ahead,
// firing as soon as affordable (same ten-frame minimum as a pilot).
// The target spends nothing except one optional dash after first contact.
function escapeTest(load,gap,dash){
  const seats=[-900,-900+gap].map(x=>({start:{x,y:165}}))
  const cost=actionCost(load.program,'LMB')
  let last=-10,dashed=false
  const chase=(w,h,target)=>{
    const fire=h.energy>=cost&&w.tick-last>=10
    if(fire)last=w.tick
    return {x:Number(target.p.x-h.p.x>100),y:0,aim:0,fire,dash:false}
  }
  const flee=(_,h)=>{
    const use=dash&&!dashed&&h.hp<100&&h.energy>=dashCost
    if(use)dashed=true
    return {x:1,y:0,aim:0,fire:false,dash:use}
  }
  stats=counters()
  const result=duel([load,ordinary[0]],seats,false,0,[chase,flee])
  return {...result,dashed,slow:stats.slow,zero:stats.zero,low:stats.low,belowDash:stats.belowDash}
}

function program(name,source,genes){
  const ir=readProgram(compile(source))
  if(typeof ir==='string')throw Error(ir)
  return {name,program:ir,source,genes}
}
const ordinary=[...new Set([...kits,...examples])].map(kit=>({name:kit.name,kit}))
const stock=samples.map(([name,source])=>program(name,source)).filter(l=>!l.program.ops.some(o=>o.op==='jump'||o.op==='charge'))

// Mutate a volley, its fields and its tick handler together. Round-trip through
// the editor so every result can be pasted straight into Lab.
const choices={
  speed:[300,450,500,630,750,850,900,900],energy:[20,34,40,50,60,75,90,100],
  angle:[0,0,3,6,10,16,30,55],bounces:[0,0,0,1,2,4],force:[0,0,-200,-150,160,200],
  reach:[80,150,220],field:[0,0,0,20,40,80,110],mode:['absorb','reflect'],
  turn:[0,0,180,320],burst:[0,0,0,55,72,90,106],dash:[0,0,80,120],
  slow:[0,0,0,10,30,50,60],time:[200,500,800,1000,1500,2000],
  poison:[0,0,0,2,4,6,8,12,16,24,40],drain:[0,0,0,0,5,12,20,30,40],
  split:[0,0,0,0,0,2,3,6,12],spread:[0,40,90,180,360]
}
function build(name,g,jump,charge){
  const {speed,angle,bounces,force,reach,field:size,mode,turn,burst,dash}=g
  const energy=Math.min(g.energy,(angle?50:100)-bounces*BOUNCE_COST)
  const ops=[]
  for(const a of angle?[-angle,angle]:[0]){
    const press={event:'press',key:'LMB',handle:a>0?'right':a?'left':'shot'}
    ops.push({...press,op:'create',speed:charge?.start??speed,energy,angle:a,bounces})
    if(charge?.wait)ops.push({...press,op:'stop'})
    if(size)ops.push({...press,op:'field',size,mode})
    if(charge){
      ops.push({...press,event:'hold',op:'charge',rate:charge.rate})
      if(charge.start)ops.push({...press,event:'release',op:'launch',speed})
    }
  }
  const tick={event:'tick',handle:'p'}
  if(turn)ops.push({...tick,op:'turn',nearest:turn,rate:720})
  if(force)ops.push({...tick,op:'push',force,reach})
  if(burst)ops.push({...tick,op:'burst',near:burst})
  if(dash)ops.push({event:'press',key:'Space',handle:'self',op:'dash',direction:'move',range:dash})
  const hit={event:'hit',handle:'p'}
  if(g.slow)ops.push({...hit,op:'slow',percent:g.slow,time:g.time})
  if(g.poison)ops.push({...hit,op:'poison',amount:g.poison})
  if(g.drain)ops.push({...hit,op:'drain',amount:g.drain})
  if(g.split)ops.push({...hit,op:'split',count:g.split,spread:g.spread})
  if(jump)attach(ops,jump)
  const ir=readProgram({version:VERSION,ops:ops.map(o=>({...o,line:1}))})
  if(typeof ir==='string')throw Error(ir)
  return {...program(name,print(ir.ops),{...g,energy}),jump,charge}
}
const base={speed:900,energy:100,angle:0,bounces:0,force:0,reach:220,field:0,mode:'reflect',turn:0,burst:0,dash:0,
  slow:0,time:1000,poison:0,drain:0,split:0,spread:40}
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
const pull={turn:320,force:-200}
const effects=[
  ['Frost',{energy:50,slow:60,time:1500}],['Venom',{poison:8}],
  ['Leech',{energy:46,drain:40}],['Shards',{split:3}]
]
const hits=[
  ...effects,...effects.map(([n,g])=>['Pull'+n,{...pull,...g}]),
  ['PullSix',{...pull,poison:6}],['PullTen',{...pull,poison:10}],
  ['PullShort',{...pull,reach:150,poison:6}],['SeekSix',{turn:320,poison:6}],
  ['SiphonLight',{...pull,energy:60,drain:10}],['SiphonHeavy',{...pull,energy:60,drain:40}],
  ['Freeze',{...pull,energy:34,slow:60,time:2000}],
  ['Siphon',{...pull,energy:60,drain:24}],
  ['SeekVenom',{turn:320,poison:8}],['SeekDose',{turn:320,energy:50,poison:14}],
  ['PullDose',{...pull,energy:50,poison:14}],['PullLight',{...pull,poison:4}],
  ['TwinVenom',{...pull,angle:3,poison:10}],['TwinFrost',{...pull,angle:6,slow:60}],
  ['TwinLeech',{...pull,angle:3,drain:24}],['Mix',{...pull,energy:50,slow:50,time:800,drain:10,poison:8}]
].map(([n,g])=>build(n,{...base,...g}))
const hasHit=load=>load.program?.ops.some(o=>o.event==='hit')
const controls=[50,60,75].map(energy=>build('Pull'+energy,{...base,...pull,energy}))
// Keep later challengers outside the breeding pool to preserve the mutation stream.
export const rechecks=[...controls,...hits,
  // M147 and M110 from 62819 13 54, and nearby poison breakpoints.
  build('RushFuse',{...base,energy:60,turn:320,force:-150,burst:75,dash:80}),
  build('SplitFuse',{...base,energy:60,turn:320,burst:75,dash:80,split:12}),
  build('Guard',{...base,...pull,energy:60,field:40,mode:'absorb',dash:80}),
  build('Mirror60',{...base,...pull,energy:60,field:80,dash:80}),
  ...[80,150].map(reach=>build('Bare'+reach,{...base,...pull,reach})),
  ...[5,8,9,10,12].map(poison=>build('Short'+poison,{...base,...pull,reach:150,poison})),
  ...[3,4,5,6,8,10].map(poison=>build('Close'+poison,{...base,...pull,reach:80,poison}))]
const initial=[...anchors,...controls,...hits]
const rng=random(seed^0x1534cd),seen=new Set(initial.map(x=>x.source))
function mutants(parents,n){
  const result=[]
  while(result.length<n){
    const g={...pick(rng,parents).genes},fresh=rng()<.25
    for(const [key,values] of Object.entries(choices))if(fresh||rng()<.22)g[key]=pick(rng,values)
    const m=build('M'+(seen.size-initial.length+1),g)
    // Need at least one point left for direct damage. Actual flight costs
    // can still make a particular landing fall back to an ordinary hit.
    const slow=g.slow?slowCost({percent:g.slow,time:g.time}):0
    if(slow+g.poison+g.drain+g.split>=m.genes.energy)continue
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

async function rank(roster,held,opponents=panel,prior){
  const cases=held?valCases:trainCases,n=cases.length,jobs=[]
  const scores=roster.map(()=>opponents.map(()=>Array(n).fill(.5)))
  const metrics=roster.map(counters)
  // A panel duel contributes to both rows. Keep mirror matches for a common denominator.
  for(const [i,a] of roster.entries())for(const [j,b] of opponents.entries()){
    if(opponents.indexOf(a)>j&&roster.includes(b))continue
    for(let k=0;k<n;k+=4)jobs.push({i,j,k,a,b,held,watch:!!a.jump||!!a.charge||held&&!prior&&hasHit(a)})
  }
  await Promise.all(workers.map(async worker=>{
    while(jobs.length){
      const job=jobs.pop(),{i,j,k,a,b}=job
      worker.postMessage(job)
      const [{values,tied,limit,issue,metrics:part}]=await once(worker,'message')
      if(part)for(const [key,value] of Object.entries(part)){
        const m=metrics[i]
        m[key]=['slow','zero','low','belowDash'].includes(key)?Math.max(m[key],value):m[key]+value
      }
      if(issue&&!audit)console.log('ID mismatch',JSON.stringify(issue))
      audit??=issue
      if(!k)checks++
      draws+=tied
      timeouts+=limit
      duels+=2*values.length
      values.forEach((v,l)=>{
        scores[i][j][k+l]=v
        if(opponents.includes(a)&&roster.includes(b))scores[roster.indexOf(b)][opponents.indexOf(a)][k+l]=1-v
      })
    }
  }))
  return roster.map((load,i)=>{
    const row=[...(prior?.find(r=>r.load===load).row??[]),...scores[i]],rates=row.map(mean)
    // Cluster by scenario, keeping the swap and every opponent together.
    const blocks=list(n,k=>mean(row.map(r=>r[k])))
    const score=mean(blocks),ci=interval(blocks,held&&repeats>1?test.length:1)
    return {load,score,ci,rates,row,metrics:metrics[i]}
  }).sort((a,b)=>b.score-a.score)
}

// What the third button can add to a program that is strong already: a defence, a way out,
// a second weapon or a trap. when tells the pilot what to wait for.
const press={event:'press',key:'E',handle:'extra'},own={event:'tick',key:'E',handle:'p'}
const shield=(energy,size,mode)=>[{...press,op:'create',speed:80,energy},{...press,op:'stop'},{...press,op:'field',size,mode}]
const actions={
  mirror:['threat',shield(40,80,'reflect')],screen:['threat',shield(40,60,'absorb')],
  leave:['threat',[{...press,handle:'self',op:'dash',direction:'left',range:120}]],
  blink:['threat',[{...press,op:'jump',alive:'extra'},{...press,op:'create',speed:500,energy:4,gone:'extra'}]],
  frost:['attack',[{...press,op:'create',speed:900,energy:20},{...press,event:'hit',handle:'p',op:'slow',percent:50,time:1500}]],
  leech:['attack',[{...press,op:'create',speed:900,energy:30},{...press,event:'hit',handle:'p',op:'drain',amount:20}]],
  well:['attack',[{...press,op:'create',speed:360,energy:40},{...own,op:'stop',after:400},{...own,op:'push',force:-200,reach:220,after:400}]],
  second:['attack',[{...press,op:'create',speed:900,energy:40}]],
  mine:['close',[{...press,op:'create',speed:80,energy:40},{...press,op:'stop'},{...own,op:'burst',near:90}]]
}
function thirdButton(){
  const leaders=rechecks.filter(l=>['Mirror60','Guard','RushFuse','Pull60'].includes(l.name))
  return leaders.flatMap(l=>[l,...Object.entries(actions).map(([name,[when,ops]])=>{
    const ir=readProgram({version:VERSION,ops:[...l.program.ops,...ops.map(o=>({...o,line:1}))]})
    if(typeof ir==='string')throw Error(name+': '+ir)
    return {...program(l.name+'+'+name,print(ir.ops)),third:{when}}
  })])
}

const time=()=>Math.round(performance.now()/1000)+'s'
const features=['angle','bounces','force','field','slow','poison','drain','split']
// An independent population keeps the control mutations and the reference
// panel unchanged. Adapt both the weapon and the jump in each family.
async function jumpSearch(){
  const draw=a=>pick(rng,a),weapons=rechecks.filter(l=>['Mirror60','Guard','RushFuse','Pull60'].includes(l.name))
  const results=[],unique=new Set()
  for(let gen=0;gen<3;gen++){
    const next=[]
    while(next.length<batch){
      const tactic=tactics[next.length%tactics.length]
      const best=results.filter(r=>r.load.jump.tactic===tactic&&r.metrics.used).slice(0,3)
      const parent=best.length&&rng()<.75?draw(best).load:draw(weapons)
      const g={...parent.genes,dash:0}
      if(rng()<.5)g.energy=draw([34,45,50,60,65,75])
      if(rng()<.25)g.speed=draw(choices.speed)
      const jump=pearl(tactic,draw,parent.jump)
      if(tactic==='return')g.energy=Math.min(g.energy,90-jump.energy-jump.bounces*BOUNCE_COST)
      const l=build('J'+(unique.size+1),g,jump)
      if(unique.has(l.source+tactic))continue
      unique.add(l.source+tactic)
      next.push(l)
    }
    results.push(...await rank(next,false))
    results.sort((a,b)=>b.score-a.score)
    console.log(time(),duels,results[0].load.name)
  }
  console.log('Search',duels,{entrants:results.length,draws,timeouts})
  // Don't select an ordinary gun masquerading as a jump. Reserve a place
  // for the other binding if it was actually used on the training maps.
  return tactics.flatMap(t=>{
    const group=results.filter(r=>r.load.jump.tactic===t&&r.metrics.used).map(r=>r.load)
    const top=group.slice(0,4),other=group.find(l=>l.jump.trigger!==top[0].jump.trigger)
    if(other&&!top.includes(other))top[3]=other
    return top
  })
}

async function chargeSearch(){
  const draw=a=>pick(rng,a),leaders=rechecks.filter(l=>['Mirror60','Guard','RushFuse','Pull60'].includes(l.name))
  const families=['park','slow','feed'],results=[],unique=new Set()
  for(let gen=0;gen<3;gen++){
    const next=[]
    while(next.length<batch){
      const family=families[next.length%families.length]
      const top=results.filter(r=>r.load.charge.family===family&&r.metrics.used).slice(0,3)
      const parent=top.length&&rng()<.75?draw(top).load:draw(leaders)
      const g={...parent.genes}
      if(rng()<.7)g.energy=draw([16,25,34,40,48,55,60,75,90])
      if(rng()<.35)g.speed=draw(choices.speed)
      if(rng()<.25)g.field=draw(choices.field)
      const charge={family,wait:family==='park',rate:draw([40,60,80,80]),
        start:family==='park'?80:family==='slow'?draw([80,180,250,300]):undefined,
        hold:draw(family==='feed'?[2,4,6,8,10,14,24,36,48]:[4,8,12,16,24,36,48,60])}
      const load=build('C'+(unique.size+1),g,undefined,charge)
      const id=load.source+charge.hold
      if(unique.has(id))continue
      unique.add(id)
      next.push(load)
    }
    results.push(...await rank(next,false))
    results.sort((a,b)=>b.score-a.score)
    console.log(time(),duels,results[0].load.name)
  }
  console.log('Search',duels,{entrants:results.length,draws,timeouts})
  // Keep the strongest slow mirrors from earlier runs even if selection changes.
  const mirror=leaders.find(l=>l.name==='Mirror60').genes
  const finalists=[...leaders,...[250,300,500].map(speed=>build('Mirror'+speed,{...mirror,speed})),
    ...families.flatMap(f=>results.filter(r=>r.load.charge.family===f&&r.metrics.used).slice(0,4).map(r=>r.load))]
  for(const [start,speed,rate,hold] of [[250,300,60,48],[300,900,80,36]]){
    const load=build('Boost'+start,{...mirror,speed},undefined,{family:'slow',wait:false,start,rate,hold})
    if(!finalists.some(l=>l.source===load.source&&l.charge?.hold===hold))finalists.push(load)
  }
  for(const speed of [250,300]){
    finalists.push(build('Feed'+speed,{...mirror,speed},undefined,{family:'feed',wait:false,rate:80,hold:36}))
  }
  return finalists
}

async function search(){
  if(thirds)return thirdButton()
  if(charges)return chargeSearch()
  if(jumps)return jumpSearch()
  const pool=[...new Set([...panel,...ordinary,...stock,...controls,...hits])]
  let parents=initial,results=[]
  for(let gen=0;gen<3;gen++){
    const next=mutants(parents,batch)
    results.push(...await rank(gen?next:[...pool,...next],false))
    results.sort((a,b)=>b.score-a.score)
    parents=[true,false].flatMap(hit=>results.filter(r=>r.load.genes&&hasHit(r.load)===hit).slice(0,6).map(r=>r.load))
    console.log(time(),duels,parents.map(p=>p.name).join(' '))
  }
  const mutantsOnly=results.filter(r=>!pool.includes(r.load))
  console.log('Mutants by feature',features.map(k=>[k,mutantsOnly.filter(r=>r.load.genes[k]).length]),
    'with hit',mutantsOnly.filter(r=>hasHit(r.load)).length)
  const top=[true,false].flatMap(hit=>mutantsOnly.filter(r=>hasHit(r.load)===hit).slice(0,6))
  const leaders=features.flatMap(key=>
    results.filter(r=>r.load.genes?.[key]).slice(0,2))
  // Keep the full original panel, all kits, explicit controls and hit probes.
  // Shortlist the other editor examples on training cases only.
  const samplesBest=results.filter(r=>stock.includes(r.load)&&!hasHit(r.load)).slice(0,2)
  const landmarks=rechecks.filter(l=>['Close4','Close6','Short8','RushFuse','Guard','Mirror60'].includes(l.name))
    .map(l=>mutantsOnly.find(r=>r.load.source===l.source)?.load??l)
  const finalists=[...new Set([...panel,...ordinary,...controls,...hits,...landmarks,...stock.filter(hasHit),
    ...[...samplesBest,...top,...leaders].map(r=>r.load)])]
  // Hold speed and guidance controls out of breeding and the reference panel.
  if(variety)for(const name of ['Mirror60','RushFuse','Guard','Pull60']){
    const g=rechecks.find(l=>l.name===name).genes
    for(const speed of [0,250,300,450,499,500,630,750]){
      const l=build(name+'-'+(speed||'off'),speed?{...g,speed}:{...g,turn:0})
      if(!finalists.some(f=>f.source===l.source))finalists.push(l)
    }
  }
  console.log('Search',duels,{entrants:results.length,draws,timeouts})
  return finalists
}

async function main(){
  console.log({seed,repeats,batch:fixed??batch,workers:workers.length,training:fixed?0:trainCases.length,validation:valCases.length})
  const selected=fixed?.map(name=>rechecks.find(l=>l.name===name))
  if(selected&&(!selected.length||selected.includes(undefined)||new Set(selected).size!==selected.length))
    throw Error('Use distinct extra opponents from '+rechecks.map(l=>l.name).join(' '))
  const finalists=selected?[...selected,rail]:await search()
  const searched=duels
  draws=timeouts=0
  const validation=await rank(finalists,true)
  console.log(time(),duels,'duels',finalists.length,'validated',
    {heldOut:duels-searched,perEntry:2*panel.length*valCases.length,draws,timeouts})
  if(variety||control||jumps||charges||thirds){
    if(charges)console.log('After genes: charge settings, duels with energy transferred')
    if(jumps)console.log('After genes: duels with jump, jumps, through solid, draws, timeouts')
    for(const {load,score,ci,metrics} of validation)
      console.log(load.name,(100*score).toFixed(1),'±'+(100*ci).toFixed(1),load.genes?JSON.stringify(load.genes):load.kit?'kit':'sample',
        ...(load.charge?[JSON.stringify(load.charge),metrics.used]:[]),
        ...(load.jump?[JSON.stringify(load.jump),metrics.used,metrics.jumps,metrics.cross,metrics.draws,metrics.timeouts]:[]))
    console.log(checks,'extra ID checks, mismatch:',!!audit)
    return
  }
  const newBest=validation.filter(r=>hasHit(r.load)).slice(0,5).map(r=>r.load)
  const compare=selected?finalists:[...new Set([...newBest,...validation.filter(r=>!hasHit(r.load)).slice(0,5).map(r=>r.load),
    validation.find(r=>r.load.kit).load])]
  const extra=selected??[...newBest,...compare.filter(l=>!hasHit(l)&&!panel.includes(l)).slice(0,2)]
  const extended=await rank(compare,true,extra,validation)
  console.log(time(),duels,checks,'extra ID checks, mismatch:',!!audit)
  console.log('Score %, 95% lower/upper, opponent scores:',panel.map(p=>p.name).join(' '))
  const pct=x=>(100*x).toFixed(1)
  for(const {load,score,ci,rates} of validation)
    console.log(load.name,pct(score),pct(score-ci),pct(score+ci),rates.map(pct).join(' '),
      load.genes?features.filter(k=>load.genes[k]).join('+'):'')
  console.log('Extended panel: original plus',extra.map(l=>l.name).join(' '),'(extra columns only)')
  for(const {load,score,ci,rates} of extended)
    console.log(load.name,pct(score),pct(score-ci),pct(score+ci),rates.slice(panel.length).map(pct).join(' '))
  for(const {load,metrics} of validation.filter(r=>hasHit(r.load)))
    console.log('Effects',load.name,JSON.stringify(metrics))
  console.log('Escape: gaps 150/260/380, durations in frames, belowDash means energy <',dashCost)
  for(const load of new Set([...(selected??hits),...newBest,...anchors.filter(l=>l.name==='Pull')]))
    for(const dash of [false,true])console.log('Escape',load.name,dash?'dash':'walk',
      JSON.stringify([150,260,380].map(gap=>escapeTest(load,gap,dash))))
  for(const load of compare.filter(l=>l.program))
    console.log(load.name+'\n'+load.source)
}
if(isMainThread&&import.meta.main){
  for(let i=0;i<Math.min(10,availableParallelism());i++)workers.push(new Worker(new URL(import.meta.url),{argv:process.argv.slice(2)}))
  try{await main()}finally{await Promise.all(workers.map(w=>w.terminate()))}
}else if(!isMainThread)parentPort.on('message',({a,b,k,held,watch})=>{
  const cases=held?valCases:trainCases
  draws=timeouts=0
  audit=undefined
  stats=watch?counters():undefined
  const values=cases.slice(k,k+4).map((s,i)=>match(a,b,s,k+i===0))
  parentPort.postMessage({values,tied:draws,limit:timeouts,issue:audit,metrics:stats})
})

