// A static, loopback-only preview server. No CSV upload or Python backend.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const port = Number(process.env.PORT || 8000);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.py':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.otf':'font/otf','.txt':'text/plain; charset=utf-8'};
const server = http.createServer((req,res)=>{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  let url;
  try {url=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400);res.end();return;}
  if(url==='/')url='/index.html';
  // Workers opened before the directory split still request flat module URLs.
  const legacy = /^\/python\/stats_program\/(\w+\.py)$/.exec(url);
  if (legacy && !fs.existsSync(path.join(root,url))) {
    for (const folder of ['statistics','machine_learning']) {
      const candidate = '/python/stats_program/' + folder + '/' + legacy[1];
      if (fs.existsSync(path.join(root,candidate))) {
        url = candidate;
        break;
      }
    }
  }
  const target=path.resolve(root,'.'+url);
  const relative=path.relative(root,target);
  if(relative.startsWith('..')||path.isAbsolute(relative)||relative.split(path.sep).some(p=>p.startsWith('.')||['node_modules','tests'].includes(p))||!types[path.extname(target)]){res.writeHead(404);res.end();return;}
  fs.stat(target,(error,stat)=>{
    if(error||!stat.isFile()){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':types[path.extname(target)],'Content-Length':stat.size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD'){res.end();return;}
    const stream=fs.createReadStream(target);stream.on('error',()=>res.destroy());stream.pipe(res);
  });
});
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?`Port ${port} is in use. Set PORT to another port and retry.`:error.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{
  const url=`http://127.0.0.1:${port}/`;
  console.log(`O-Stats: ${url}\nKeep this window open. Ctrl+C stops the server.`);
  if(process.argv.includes('--open')){
    const {spawn}=require('node:child_process');
    if(process.platform==='win32')spawn('cmd',['/c','start','',url],{windowsHide:true,stdio:'ignore'}).unref();
  }
});
