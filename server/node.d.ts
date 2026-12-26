// Only the built-ins used here. The project doesn't install @types/node.
declare const process:{
  env:Record<string,string|undefined>
  argv:string[]
  exitCode:number
  once(signal:'SIGINT'|'SIGTERM',listener:()=>void):void
}

declare module 'node:sqlite'{
  type Value=string|number|null
  type Row=Record<string,Value>
  interface StatementSync{
    get(...values:Value[]):Row|undefined
    all(...values:Value[]):Row[]
    run(...values:Value[]):{lastInsertRowid:number,changes:number}
  }
  export class DatabaseSync{
    constructor(path:string)
    exec(sql:string):void
    prepare(sql:string):StatementSync
    close():void
  }
}

declare module 'node:crypto'{
  interface Bytes{toString(encoding:'hex'|'base64url'):string}
  export function randomBytes(n:number):Bytes
  export function randomInt(max:number):number
  export function scrypt(password:string,salt:string,size:number,done:(error:Error|null,key:Bytes)=>void):void
  export function timingSafeEqual(a:Uint8Array,b:Uint8Array):boolean
  export function createHash(name:'sha256'):{update(value:string):{digest(format:'hex'):string}}
}

declare module 'node:fs'{
  export function writeFileSync(path:string,data:string,options:{flag:'wx'}):void
  export function mkdirSync(path:string,options:{recursive:true}):string|undefined
}
declare module 'node:fs/promises'{
  export function readFile(file:string):Promise<Uint8Array>
  export function realpath(file:string):Promise<string>
}
declare module 'node:path'{
  export function dirname(path:string):string
  export function extname(path:string):string
  export function isAbsolute(path:string):boolean
  export function relative(from:string,to:string):string
  export function resolve(...parts:string[]):string
}

declare module 'node:http'{
  export interface IncomingMessage{
    url?:string
    method?:string
    headers:Record<string,string|undefined>
    socket:{remoteAddress?:string}
    iterator(options:{destroyOnReturn:false}):AsyncIterable<Uint8Array>
    resume():void
  }
  export interface ServerResponse{
    statusCode:number
    setHeader(name:string,value:string):void
    end(body?:string|Uint8Array):void
  }
  export interface Server{
    on(event:'close',listener:()=>void):void
    listen(port:number,host:string,listener:()=>void):void
    close():void
  }
  export function createServer(listener:(req:IncomingMessage,res:ServerResponse)=>void):Server
}

declare module 'node:worker_threads'{
  export class Worker{
    constructor(url:URL)
    on(event:'message',listener:(data:import('./grader.ts').Answer)=>void):void
    on(event:'error',listener:(e:Error)=>void):void
    on(event:'exit',listener:()=>void):void
    postMessage(data:import('./grader.ts').Check):void
    terminate():Promise<number>
  }
  export const parentPort:{
    on(event:'message',listener:(data:import('./grader.ts').Check)=>void):void
    postMessage(value:import('./grader.ts').Answer):void
  }|null
}
