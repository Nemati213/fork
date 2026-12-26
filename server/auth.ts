import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import type {DatabaseSync} from 'node:sqlite'
import type {IncomingMessage,ServerResponse} from 'node:http'
import {day,limits,transaction,type Org,type Teacher} from './db.ts'
import {Failure,field,invalid,name,quota,unauthorized,type Body} from './validation.ts'

function emailOf(value:unknown){
  const email=field(value,254).toLowerCase()
  if(!/^[^\s@\p{C}]+@[^\s@\p{C}]+\.[^\s@\p{C}]+$/u.test(email))invalid('Укажите почту')
  return email
}

function derive(password:string,salt:string){
  return new Promise<string>((resolve,reject)=>{
    scrypt(password,salt,64,(err,key)=>err?reject(err):resolve(key.toString('hex')))
  })
}

export async function hashed(password:unknown){
  if(typeof password!=='string'||[...password].length<8)invalid('Пароль должен содержать минимум 8 знаков')
  const salt=randomBytes(16).toString('hex')
  return salt+':'+await derive(password,salt)
}
async function matches(password:string,stored:string){
  const [salt,expected]=stored.split(':')
  return timingSafeEqual(encoder.encode(await derive(password,salt)),encoder.encode(expected))
}
export async function account(body:Body){
  const email=emailOf(body.email),user=name(body.name)
  return {email,name:user,password:await hashed(body.password)}
}

export function addTeacher(db:DatabaseSync,org:number,role:Teacher['role'],user:Awaited<ReturnType<typeof account>>){
  const {name,email,password}=user
  if(db.prepare('SELECT 1 FROM teachers WHERE email=?').get(email))
    throw new Failure(409,'email_taken','Эта почта уже зарегистрирована')
  const id=db.prepare('INSERT INTO teachers(org,name,email,password,role) VALUES (?,?,?,?,?)')
    .run(org,name,email,password,role).lastInsertRowid
  return {id,name,email,role}
}

const dummy=randomBytes(16).toString('hex')+':'+randomBytes(64).toString('hex')
const encoder=new TextEncoder()
export async function login(db:DatabaseSync,body:Body){
  const email=emailOf(body.email)
  if(typeof body.password!=='string')invalid()
  const row=db.prepare('SELECT id,password FROM teachers WHERE email=?').get(email)
  if(!await matches(body.password,String(row?.password??dummy))||!row)
    throw new Failure(401,'credentials','Неверная почта или пароль')
  return Number(row.id)
}

function digest(value:string){
  return createHash('sha256').update(value).digest('hex')
}
type Kind='teacher'|'student'
const cookies={teacher:'fork_t',student:'fork_s'}

export function sessions(db:DatabaseSync,req:IncomingMessage,res:ServerResponse,secure:boolean,now:()=>number){
  const cookie=(kind:Kind)=>{
    const prefix=cookies[kind]+'='
    return (req.headers.cookie??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(prefix))?.slice(prefix.length)
  }
  function current(kind:Kind){
    const token=cookie(kind)
    if(!token)unauthorized()
    const row=db.prepare('SELECT '+kind+' AS id FROM sessions WHERE hash=? AND expires>?').get(digest(token),now())
    if(!row?.id)unauthorized()
    return Number(row.id)
  }
  function set(kind:Kind,id?:number){
    const previous=cookie(kind),token=id?randomBytes(32).toString('hex'):'',ttl=id?90*day:0
    if(previous)db.prepare('DELETE FROM sessions WHERE hash=? AND '+kind+' IS NOT NULL').run(digest(previous))
    if(id){
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now())
      db.prepare('INSERT INTO sessions(hash,expires,'+kind+') VALUES (?,?,?)').run(digest(token),now()+ttl,id)
    }
    res.setHeader('Set-Cookie',cookies[kind]+'='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+ttl/1000+(secure?'; Secure':''))
  }
  function me(id=current('teacher')){
    const teacher=db.prepare('SELECT id,name,email,role,org FROM teachers WHERE id=?').get(id) as Teacher & {org:number}
    if(!teacher)unauthorized()
    const {org:orgId,...user}=teacher
    const org=db.prepare('SELECT * FROM orgs WHERE id=?').get(orgId) as Org
    return {user,org:{...org,active:org.until>now(),limits:limits[org.plan]}}
  }
  function owner(){
    const identity=me()
    if(identity.user.role!=='owner')throw new Failure(403,'forbidden','Только для владельца')
    return identity
  }
  async function signup(body:Body){
    const org=name(body.org),user=await account(body)
    return transaction(db,()=>{
      const id=db.prepare('INSERT INTO orgs(name,plan,until) VALUES (?,?,?)').run(org,'trial',now()+14*day).lastInsertRowid
      return addTeacher(db,id,'owner',user).id
    })
  }
  async function invite(body:Body){
    owner()
    const user=await account(body)
    return transaction(db,()=>{
      const {org}=owner()
      const count=db.prepare('SELECT count(*) AS n FROM teachers WHERE org=?').get(org.id)!
      quota(org,now(),'teachers',Number(count.n))
      return addTeacher(db,org.id,'teacher',user)
    })
  }
  async function password(body:Body){
    const id=current('teacher'),row=db.prepare('SELECT password FROM teachers WHERE id=?').get(id)!
    if(typeof body.old!=='string'||!await matches(body.old,String(row.password)))
      throw new Failure(403,'credentials','Старый пароль не подошёл')
    const next=await hashed(body.new)
    transaction(db,()=>{
      db.prepare('UPDATE teachers SET password=? WHERE id=?').run(next,id)
      db.prepare('DELETE FROM sessions WHERE teacher=? AND hash<>?').run(id,digest(cookie('teacher')!))
    })
  }
  return {current,set,me,owner,signup,invite,password}
}
