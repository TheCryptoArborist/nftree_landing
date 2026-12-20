// One short, explicitly approved production diagnostic. Disabled unless both
// constants are pinned at release. No wallet, user-selected query or storage.
import {createHash} from 'node:crypto';
import {liveCheck} from '../../marketplace/pool-live-check.mjs';
const accessHash='903eb7913d039974c62a2be1cd2ba6057e9fb10aa2a320402a5d374e55a2bdff';
const expiresMs=1797795153000;
const reply=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Netlify-CDN-Cache-Control':'no-store'}});
let result;
export default async function probe(request){
 const url=new URL(request.url);
 const auth=request.headers.get('Authorization')||'';
 const left=expiresMs-Date.now();
 if(!accessHash||left<=0||left>3600000||request.method!=='GET'||url.search||
    url.origin!=='https://nftree.net'||url.pathname!=='/.netlify/functions/nftree-pool-preflight'||
    !/^Bearer [a-f0-9]{64}$/.test(auth)||
    createHash('sha256').update(auth.slice(7)).digest('hex')!==accessHash)
  return reply({error:'Unavailable'},404);
 try{
  result??=liveCheck();
  const proof=await result;
  if(Date.now()-proof.head.timeMs>60000||Date.now()>=expiresMs){result=undefined;return reply({error:'Expired'},410);}
  return reply(proof,200);
 }catch{
  result=undefined;
  return reply({error:'Evidence unavailable'},503);
 }
}
