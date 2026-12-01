import worker from '../worker.js';
import {getDatabase} from '../database.js';
export default {
 async fetch(request) {
  const url=new URL(request.url);
  const route=url.searchParams.get('__route');
  if(route!==null){url.pathname='/'+route.replace(/^\/+/, '');url.searchParams.delete('__route')}
  const routed=new Request(url,request);
  // The login screen can load while the database integration is being configured.
  if(url.pathname==='/')return worker.fetch(routed,{});
  try{return await worker.fetch(routed,{DB:await getDatabase()})}
  catch(error){console.error('Database initialization failed',error.message);return Response.json({error:'Database is temporarily unavailable. Please retry shortly.'},{status:503,headers:{'Cache-Control':'no-store'}})}
 }
};
