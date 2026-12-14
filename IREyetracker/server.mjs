import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url));
http.createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(root))throw Error();const body=await readFile(file);res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','mjs':'text/javascript','css':'text/css','md':'text/markdown','wasm':'application/wasm'})[file.split('.').pop()]||'application/octet-stream');res.end(body)}catch{res.writeHead(404);res.end('Not found')}}).listen(4173,'127.0.0.1',()=>console.log('IREyetracker: http://localhost:4173'));
