// Одноразовая проверка семантики. Принимает JSON. Здесь нет сети, физики карты и запуска исходников игроков.
const requireRule = (valid, error) => { if (!valid) throw new Error(error) }
const int = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi
const list = Array.isArray
const record = x => x !== null && typeof x === 'object' && !list(x)
const events = ['move', 'fire']
const keys = ['dx','dy','dash','i']

export function compile(text, settings = {}) {
  requireRule(typeof text === 'string' && text.length <= 4096, 'size')
  const m = JSON.parse(text)
  requireRule(record(m) && m.api === 1 && Object.keys(m).length === 4 && record(m.params), 'schema')
  const params = Object.create(null)
  for (const [k,p] of Object.entries(m.params)) {
    requireRule(/^[a-z][a-z0-9_]{0,15}$/.test(k) && !keys.includes(k) && list(p) && p.length === 3, 'parameter')
    const [lo,hi,base] = p
    const v = Object.hasOwn(settings,k) ? settings[k] : base
    requireRule(int(lo,-1000,1000) && int(hi,lo,1000) && int(base,lo,hi) && int(v,lo,hi), 'range')
    params[k] = v
  }
  requireRule(Object.keys(settings).every(k=>Object.hasOwn(params,k)), 'unknown setting')
  function expression(x,depth) {
    requireRule(depth<=12,'depth')
    if(int(x,-1000,1000)) return
    if(typeof x === 'string' && (keys.includes(x) || Object.hasOwn(params,x))) return
    requireRule(list(x) && ['+','-','*','div','if'].includes(x[0]) && x.length === (x[0]==='if'?4:3),'expression')
    for(const v of x.slice(1)) expression(v,depth+1)
  }
  function block(code,event,depth) {
    requireRule(depth<=4 && list(code),'block')
    for(const op of code) {
      requireRule(list(op) && op.length===3,'operation')
      const [tag,a,b]=op
      requireRule(tag==='repeat' || tag===(event==='move'?'move':'spawn'),'capability')
      expression(a,0)
      if(tag==='repeat') block(b,event,depth+1)
      else expression(b,0)
    }
  }
  for(const key of events) block(m[key],key,0)
  return function tick(state,input) {
    requireRule(int(state.energy,0,500) && int(state.active,0,24) && int(state.cool,0,6),'state')
    requireRule(int(input.dx,-1,1) && int(input.dy,-1,1) && typeof input.dash==='boolean' && typeof input.press==='boolean','input')
    const ctx = {...params,dx:input.dx,dy:input.dy,dash:Number(input.dash),i:0}
    let fuel=512, mx=0, my=0, shotCost=0
    const bullets=[]
    function charge(){requireRule(--fuel>=0,'budget')}
    function value(x) {
      charge()
      if(!list(x)) return typeof x==='number'?x:ctx[x]
      const a=value(x[1])
      if(x[0]==='if') return value(a?x[2]:x[3])
      const b=value(x[2])
      const n=x[0]==='+'?a+b:x[0]==='-'?a-b:x[0]==='*'?a*b:Math.floor(a/b)
      requireRule(int(n,-1000000,1000000),'arithmetic')
      return n
    }
    function exec(code) {
      for(const [op,a,b] of code) {
        charge()
        const n=value(a)
        if(op==='repeat') {
          requireRule(int(n,0,32),'repeat')
          const prev=ctx.i
          for(let j=0;j<n;j++){charge();ctx.i=j;exec(b)}
          ctx.i=prev
        } else if(op==='move') {
          mx+=n;my+=value(b)
        } else {
          const power=value(b)
          requireRule(int(n,-180,180) && int(power,1,100),'spawn')
          requireRule(bullets.length<12,'batch')
          shotCost+=5*power
          bullets.push({offset:n,power})
        }
      }
    }
    if(input.dx || input.dy) exec(m.move)
    const trigger=input.press && !state.cool
    if(trigger) exec(m.fire)
    // Нормируем диагональ до единичной скорости. Проба работает в свободном поле.
    const d=Math.hypot(mx,my), length=Math.abs(mx)===Math.abs(my)?Math.abs(mx):d
    const fee=Math.ceil(length*(length-1))
    const step=fee<=state.energy && length<=20
    const available=state.energy-(step?fee:0)
    const reason=!input.press?'idle':!trigger?'cooldown':!bullets.length?'empty':
      state.active+bullets.length>24?'capacity':shotCost>available?'energy':'ok'
    const sent=reason==='ok'?bullets:[]
    return {dx:step && d?mx/d*length:0,dy:step && d?my/d*length:0,moveAccepted:step,
      energy:available-(sent.length?shotCost:0),active:state.active+sent.length,
      cool:sent.length?6:Math.max(state.cool-1,0),bullets:sent,reason,ops:512-fuel}
  }
}
