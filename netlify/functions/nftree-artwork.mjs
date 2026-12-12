import {rarityStyle} from '../../public/card-design.js';
import {SuiGrpcClient} from '@mysten/sui/grpc';
import {galleryItem,NFTREE_TYPE} from './grove-core.mjs';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL||'https://fullnode.mainnet.sui.io:443'});
const gateways=new Set(['gateway.pinata.cloud','ipfs.io','dweb.link']);
export function allowedArtworkUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&gateways.has(u.hostname)&&/^\/ipfs\/(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|bafy[a-z2-7]+|bafk[a-z2-7]+)(?:\/|$)/.test(u.pathname);}catch{return false;}}
export function normalizedArtworkUrl(value){
 try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.endsWith('.mypinata.cloud'))return `https://gateway.pinata.cloud${u.pathname}`;return value;}catch{return '';}
}
export default async request=>{
 if(request.method!=='GET')return new Response('Use GET',{status:405});
 const id=new URL(request.url).searchParams.get('id');if(!/^0x[a-f0-9]{64}$/.test(id||''))return new Response('Invalid NFTree',{status:400});
 try{
  const signal=AbortSignal.timeout(15000);
  const {objects}=await client.getObjects({objectIds:[id],include:{json:true,display:true},signal});
  if(objects[0]?.type!==NFTREE_TYPE)return new Response('NFTree not found',{status:404});
  const item=galleryItem(objects[0]),image=normalizedArtworkUrl(item.image);if(!allowedArtworkUrl(image))return new Response('This artwork host does not support share-card downloads.',{status:422});
  const url=new URL(image),sources=[url.href,...[...gateways].filter(h=>h!==url.hostname).map(h=>`https://${h}${url.pathname}`)];
  for(const source of sources){
   const response=await fetch(source,{signal,redirect:'error'}).catch(()=>null);if(!response?.ok)continue;
   const type=(response.headers.get('content-type')||'').split(';')[0];
   if(!['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'].includes(type)){await response.body?.cancel();continue;}
   const limit=4*1024*1024;if(Number(response.headers.get('content-length'))>limit){await response.body?.cancel();continue;}
   const reader=response.body.getReader(),chunks=[];let size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('Artwork too large');}chunks.push(value);}
   return new Response(Buffer.concat(chunks),{headers:{'access-control-allow-origin':'https://tree-token.xyz','content-type':type,'x-nftree-rarity':rarityStyle(item.rarity)?.label||'','cache-control':'public,max-age=3600','x-content-type-options':'nosniff'}});
  }
  return new Response('Artwork could not be downloaded. Try another NFTree.',{status:422});
 }catch{return new Response('Artwork download unavailable. Try again or choose another NFTree.',{status:503});}
};
