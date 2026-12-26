import {createApp} from './app.ts'

const {PORT='8787',HOST='127.0.0.1',FORK_DB='data/fork.sqlite',FORK_ORIGIN,FORK_PROXY}=process.env
const origin=FORK_ORIGIN??'http://'+(HOST.includes(':')?'['+HOST+']':HOST)+':'+PORT
const server=createApp({db:FORK_DB,dist:'dist',origin,proxy:FORK_PROXY==='1'})
server.listen(Number(PORT),HOST,()=>console.log('FORK Класс',origin))
function shutdown(){
  server.close()
}
process.once('SIGINT',shutdown)
process.once('SIGTERM',shutdown)
