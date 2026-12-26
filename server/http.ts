import type {IncomingMessage,ServerResponse} from 'node:http'
import {readFile,realpath} from 'node:fs/promises'
import {extname,isAbsolute,relative,resolve} from 'node:path'
import {Failure,invalid,missing,type Body} from './validation.ts'

export function headers(res:ServerResponse){
  res.setHeader('Content-Security-Policy',[
    "default-src 'self'","script-src 'self'","style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:","object-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'self'"
  ].join('; '))
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-store')
}

export function json(res:ServerResponse,value:unknown,status=200){
  res.statusCode=status
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

export function error(res:ServerResponse,e:unknown){
  if(e instanceof Failure)return json(res,{error:{code:e.code,message:e.message}},e.status)
  // Parser and database errors can contain request data. Log only the server location.
  const at=e instanceof Error?e.stack?.match(/server[\\/][a-z-]+\.ts:\d+:\d+/i)?.[0]:undefined
  console.error('FORK: внутренняя ошибка',at??'')
  json(res,{error:{code:'internal',message:'Внутренняя ошибка сервера'}},500)
}

export async function readBody(req:IncomingMessage,origins:string[],limit=32*1024):Promise<Body>{
  if(!origins.includes(req.headers.origin??''))throw new Failure(403,'origin','Недопустимый источник запроса')
  const type=req.headers['content-type']?.split(';')[0].trim().toLowerCase()
  if(type!=='application/json')
    throw new Failure(415,'content_type','Ожидается application/json')
  const tooLarge=new Failure(413,'too_large','Запрос больше '+limit/1024+' КБ')
  if(Number(req.headers['content-length'])>limit)throw tooLarge
  const decoder=new TextDecoder()
  let text='',size=0
  for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.byteLength
    if(size>limit)throw tooLarge
    text+=decoder.decode(chunk,{stream:true})
  }
  if(!size)return {}
  let data:unknown
  try{data=JSON.parse(text+decoder.decode())}
  catch{invalid('Некорректный JSON')}
  if(!data||typeof data!=='object'||Array.isArray(data))invalid()
  return data as Body
}

const pages=new Map([['/','class.html'],['/play','play.html'],['/teacher','teacher.html'],['/builder','builder.html'],['/arena','index.html']])
const mime=new Map([
  ['.html','text/html; charset=utf-8'],['.js','text/javascript; charset=utf-8'],['.css','text/css; charset=utf-8'],
  ['.svg','image/svg+xml'],['.png','image/png'],['.jpg','image/jpeg'],['.webp','image/webp'],['.ico','image/x-icon'],
  ['.woff2','font/woff2'],['.woff','font/woff'],['.wav','audio/wav'],['.mp3','audio/mpeg'],['.json','application/json']
])

export async function serve(dist:string,path:string,res:ServerResponse){
  let file=pages.get(path)
  if(!file){
    try{file=decodeURIComponent(path.slice(1))}
    catch{missing()}
  }
  if(!path.startsWith('/')||file.split('/').some(s=>!/^[\w-][\w.-]*$/.test(s)||s.endsWith('.')))missing()
  const ext=extname(file),type=mime.get(ext)
  if(!type)missing()
  try{
    const root=await realpath(dist),target=await realpath(resolve(root,file))
    const local=relative(root,target)
    if(isAbsolute(local)||local.startsWith('..'))missing()
    const bytes=await readFile(target)
    res.setHeader('Content-Type',type)
    if(ext!=='.html'&&/^assets\/.+-[\w-]{8,}\.\w+$/.test(file))
      res.setHeader('Cache-Control','public, max-age=31536000, immutable')
    res.end(bytes)
  }catch(e){
    if(['ENOENT','EISDIR','ENOTDIR','ENAMETOOLONG'].includes((e as {code:string}).code))missing()
    throw e
  }
}
