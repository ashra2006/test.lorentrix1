import http from 'node:http';
import worker from './worker.js';
import {getDatabase} from './database.js';
const DB=await getDatabase();
const server=http.createServer(async(req,res)=>{
 try {
  let body='';for await(const chunk of req){body+=chunk;if(body.length>20000){res.writeHead(413);res.end('Request too large');return}}
  const host=req.headers.host;
  const protocol=req.headers['x-forwarded-proto']==='https'?'https':'http';
  const response=await worker.fetch(new Request(protocol+'://'+host+req.url,{method:req.method,headers:req.headers,body:body||undefined}),{DB});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error(error);res.writeHead(500);res.end('Unable to process request')}
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('Training Console is running'));
