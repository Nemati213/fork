import {defineConfig} from 'vite'

const pages={'/play':'/play.html','/teacher':'/teacher.html','/class':'/class.html','/builder':'/builder.html'} as Record<string,string>
export default defineConfig({
  server:{proxy:{'/api':{target:'http://127.0.0.1:8787',headers:{origin:'http://127.0.0.1:8787'}}}},
  // The Class server serves pages without .html. Keep the same addresses in dev.
  plugins:[{name:'class-pages',configureServer(server){
    server.middlewares.use((req,_res,next)=>{
      const [path,query]=(req.url??'').split('?')
      if(pages[path])req.url=pages[path]+(query?'?'+query:'')
      next()
    })
  }}],
  build:{rolldownOptions:{input:['index.html','class.html','play.html','teacher.html','builder.html']}}
})
