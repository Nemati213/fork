export type Point = { x: number, y: number }
export type Wall = Point & { w: number, h: number }
export const X = 2000, Y = 1500, R = 24
export const clamp = (v:number, a:number, b:number) => Math.min(b,Math.max(a,v))
export const distance = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y)
export const angle = (a:Point,b:Point) => Math.atan2(b.y-a.y,b.x-a.x)
export function along(p:Point, a:number, d:number) {
  return {x:p.x+d*Math.cos(a),y:p.y+d*Math.sin(a)}
}

// The middle is open so the first fight starts in sight of the hill.
export const docks=[
  {x:-1450,y:-880,name:'Сосновый порт',color:'#18ae88'},
  {x:1450,y:-880,name:'Северный цех',color:'#8a60dd'},
  {x:1450,y:880,name:'Янтарная бухта',color:'#e88924'},
  {x:-1450,y:880,name:'Южный склад',color:'#178fc6'}
]
export const DOCK_RADIUS=105
export const walls:Wall[] = []
function add(x:number,y:number,w:number,h:number) { walls.push({x,y,w,h}) }
add(-590,-66,124,170)
add(-456,245,206,86)
add(-326,-238,176,82)
add(112,-288,92,118)
add(345,-58,146,91)
add(322,249,95,176)
add(-62,377,163,85)
add(-772,-327,122,91)
add(-838,223,102,148)
add(634,-363,192,104)
add(672,96,103,179)
add(-80,-542,190,92)
for(const sy of [-1,1]){
  for (let i=-3;i<=3;i++) {
    const wide = i%2===0
    add(i*390-72,sy*(wide?855:712)-60,wide?192:102,wide?96:161)
  }
  for(const sx of [-1,1]){
    add(sx*1200-75,sy*375-80,163,111)
    add(sx*1010-68,sy*110-60,114,118)
    add(sx*1650-53,sy*695-100,106,200)
    add(sx*1380-100,sy*1110-48,200,96)
    add(sx*870-75,sy*1250-64,150,128)
    add(sx*1830-50,sy*238-86,100,172)
    add(sx*510-100,sy*1110-42,200,84)
  }
}

export function valid(p:Point,r=R) {
  return Math.abs(p.x)<X-r && Math.abs(p.y)<Y-r &&
    !walls.some(w=>p.x>=w.x-r && p.x<=w.x+w.w+r && p.y>=w.y-r && p.y<=w.y+w.h+r)
}

// Segment against the expanded solid. Infinity means no contact within this step.
export function obstruction(a:Point,b:Point,r:number){
  const dx=b.x-a.x,dy=b.y-a.y
  const left=Math.min(a.x,b.x)-r,right=Math.max(a.x,b.x)+r
  const top=Math.min(a.y,b.y)-r,bottom=Math.max(a.y,b.y)+r
  let hit=Infinity
  if(Math.abs(b.x)>X-r) hit=(Math.sign(b.x)*(X-r)-a.x)/dx
  if(Math.abs(b.y)>Y-r) hit=Math.min(hit,(Math.sign(b.y)*(Y-r)-a.y)/dy)
  for(const w of walls){
    if(right<w.x || left>w.x+w.w || bottom<w.y || top>w.y+w.h)continue
    const l=w.x-r,t=w.y-r,h=w.y+w.h+r,k=w.x+w.w+r
    const enter=Math.max(0,dx?(dx>0?l-a.x:k-a.x)/dx:0,dy?(dy>0?t-a.y:h-a.y)/dy:0)
    const leave=Math.min(1,dx?(dx>0?k-a.x:l-a.x)/dx:1,dy?(dy>0?h-a.y:t-a.y)/dy:1)
    if(enter<=leave) hit=Math.min(enter,hit)
  }
  return hit
}

export function travel(p:Point,a:number,d:number,r=R){
  const end=along(p,a,d)
  const t=obstruction(p,end,r)
  return t===Infinity?end:along(p,a,Math.max(0,t*d-0.01))
}

// Solve the relative trajectory of two moving circles, including an initial overlap.
export function contact(a:Point,b:Point,c:Point,d:Point,r:number){
  const x=a.x-c.x,y=a.y-c.y,dx=b.x-d.x-x,dy=b.y-d.y-y
  const gap=x*x+y*y-r*r
  if(gap<=0)return 0
  const speed=dx*dx+dy*dy,dot=x*dx+y*dy
  if(!speed || dot>=0)return Infinity
  const disc=dot*dot-gap*speed
  if(disc<0)return Infinity
  const time=(-dot-Math.sqrt(disc))/speed
  return time<=1?time:Infinity
}
