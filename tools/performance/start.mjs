import {spawn} from 'node:child_process'
import {connect} from 'node:net'
const children=[]
function ensure(port,cmd,args){
  const socket=connect(port,'127.0.0.1')
  socket.once('connect',()=>{console.log(port,'уже занят');socket.end()})
  socket.once('error',()=>children.push(spawn(cmd,args,{stdio:'inherit'})))
}
ensure(8000,'python3',['-m','http.server','8000','--directory','dist','--bind','127.0.0.1'])
ensure(4186,process.execPath,['tools/quality/watch/start.mjs'])
ensure(4187,process.execPath,['tools/performance/server.mjs'])
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>children.forEach(c=>c.kill()))
