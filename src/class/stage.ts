import {HZ,type Input} from '../abilities.ts'
import {angle,type Point} from '../map.ts'
import {Run,type Scene} from '../challenge.ts'
import type {Program} from '../lab.ts'
import {draw,record,resize,resetCamera,frameOn,pointTo,marks,mouse,labCursor} from '../view.ts'
import {hear,unlock} from '../audio.ts'

// Plays graded scenes on the shared arena canvas. One stage per page.
export function stage(canvas:HTMLCanvasElement,hooks:{tick?:(run:Run)=>void,end?:(run:Run)=>void,input?:(run:Run,input:Input)=>void}){
  let program:Program={version:4,ops:[]},run:Run|undefined
  let playing=false,manual=false,slow=false,acc=0,last=performance.now(),tail=0
  let down=false,queued=false,space=false,spaceQueued=false
  const keys=new Set<string>()
  function show(next:Program,scene:Scene){
    program=next
    run=new Run(program,scene)
    acc=tail=0
    marks.length=0
    for(const g of scene.goals){
      if(g.kind==='reach')marks.push({p:g.p,radius:g.radius,text:'сюда',tone:'#079e91'})
      if(g.kind==='spare')marks.push({hero:g.target,radius:40,text:'не задеть',tone:'#5b6f8d'})
    }
    const points:Point[]=[scene.hero,...Object.values(scene.targets),...marks.flatMap(m=>m.p?[m.p]:[])]
    frameOn(points)
    resetCamera(scene.hero)
    frameOn(points)
  }
  function start(next:Program,scene:Scene,byHand=false){
    show(next,scene)
    manual=byHand
    playing=true
    keys.clear()
    down=queued=space=spaceQueued=false
    if(byHand)canvas.focus({preventScroll:true})
  }
  function frame(now:number){
    requestAnimationFrame(frame)
    let dt=Math.max(0,Math.min(.1,(now-last)/1000))
    last=now
    if(!run||!canvas.clientWidth)return
    if(slow)dt/=4
    if(playing){
      acc+=dt*HZ
      while(acc>=1&&playing){
        if(manual){
          const key=(name:string)=>Number(keys.has('Key'+name)),cursor=labCursor()
          const input={x:key('D')-key('A'),y:key('S')-key('W'),aim:angle(run.world.heroes[0].p,cursor),
            fire:queued||down,dash:spaceQueued||space,cursor}
          hooks.input?.(run,input)
          run.step(input)
          queued=spaceQueued=false
        }else run.step()
        record(run.world);hear(run.world)
        acc--
        hooks.tick?.(run)
        if(!manual&&run.done){playing=false;acc=0;tail=.6;hooks.end?.(run)}
      }
    }else tail=Math.max(0,tail-dt)
    if(!manual)pointTo(run.cursor)
    draw(run.world,playing||tail?dt:0,run.world.tick/HZ+(playing?0:now/1000),true,null,playing?acc:1)
  }
  function track(e:PointerEvent){
    const box=canvas.getBoundingClientRect()
    mouse.x=e.clientX-box.left;mouse.y=e.clientY-box.top;mouse.moved=true
  }
  canvas.addEventListener('pointermove',e=>{if(manual)track(e)})
  canvas.addEventListener('pointerdown',e=>{
    unlock()
    if(!manual||e.button)return
    e.preventDefault()
    // A tap on a touch screen has no move before it.
    track(e)
    canvas.focus({preventScroll:true})
    canvas.setPointerCapture(e.pointerId)
    down=queued=true
  })
  canvas.addEventListener('lostpointercapture',()=>{down=false})
  canvas.addEventListener('blur',()=>{keys.clear();down=space=false})
  canvas.addEventListener('keydown',e=>{
    if(!manual||e.ctrlKey||e.metaKey||e.altKey)return
    if(e.code==='Space'){e.preventDefault();if(!e.repeat)space=spaceQueued=true}
    if(/^Key[WASD]$/.test(e.code)){e.preventDefault();keys.add(e.code)}
  })
  canvas.addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='Space')space=false})
  new ResizeObserver(()=>resize()).observe(canvas)
  requestAnimationFrame(frame)
  return {show,start,unlock,
    stop(){playing=false;manual=false},
    // Drag support for the task builder. Marker 4 is the goal circle.
    place(id:number,p:Point){
      const hero=run?.world.heroes[id]
      if(hero)hero.p=hero.prev={...p}
      else for(const m of marks)if(m.p)m.p=p
    },
    get run(){return run},
    slow(){slow=!slow;return slow},
    get manual(){return manual},get playing(){return playing}}
}
