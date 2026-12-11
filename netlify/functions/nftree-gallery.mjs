import {readFile} from 'node:fs/promises';
import {SuiGrpcClient} from '@mysten/sui/grpc';
import {getDatabase} from '@netlify/database';
import {sharedGallery} from '../../public/grove-sharing.js';
import {loadGrove} from './grove-core.mjs';
import {holderName} from '../../scripts/holders/names.mjs';
import {galleryMetadata,selectPreview} from '../lib/gallery-meta.mjs';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:'https://fullnode.mainnet.sui.io:443'});
const template=readFile('public/index.html','utf8');
async function profileFor(owner){try{const rows=await getDatabase().sql`SELECT profile FROM nftree_collector_profiles WHERE owner=${owner}`;return rows[0]?.profile;}catch{return null;}}
export default async request=>{
 if(!['GET','HEAD'].includes(request.method))return new Response('Use GET',{status:405});
 const url=new URL(request.url),route=sharedGallery('/grove/'+(url.searchParams.get('collector')||url.pathname.split('/').filter(Boolean).at(-1)));
 const base={title:'NFTree collector gallery',description:'Explore original NFTree artwork and the collector behind it.',url:'https://nftree.net'+(route?.name?'/grove/'+route.name:route?.address?'/grove/'+route.address:'/grove')};
 const crawler=/bot|crawler|spider|facebookexternalhit|facebot|whatsapp|slack|discord|telegram|linkedin|pinterest/i.test(request.headers.get('user-agent')||'');
 // People get the gallery immediately; link crawlers receive enriched server metadata.
 if(!crawler)return new Response(request.method==='HEAD'?null:galleryMetadata(await template,base),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','vary':'User-Agent'}});
 let metadata=base,complete=false;
 if(route&&!route.invalid){
  try{
   const signal=AbortSignal.timeout(20000);
   const work=async()=>{
    const owner=route.name?(await client.resolveNameServiceAddress({name:route.name,signal})).address:route.address;if(!owner)return base;
    const [collection,identity,profile]=await Promise.all([loadGrove(client,owner,signal),holderName(client,owner,signal),profileFor(owner)]);
    if(collection.warnings?.length)return base;
    const requestedArt=url.searchParams.get('art'),specific=collection.items.find(x=>x.nftree&&x.id===requestedArt);
    const artwork=selectPreview(collection.items,specific?[specific.id]:(profile?.showcase||[])),name=identity.suinsName||route.name||`${owner.slice(0,8)}…${owner.slice(-6)}`;
    if(specific)base.url+='?art='+encodeURIComponent(specific.id);
    return {...base,title:specific?`${specific.name} | ${name} | NFTree`:`${name} | NFTree artwork gallery`,description:`Explore ${name}’s collection of ${collection.items.filter(x=>x.nftree).length} NFTrees. View the original artwork and collector showcase.`,image:artwork?`https://nftree.net/api/nftree-social-image?id=${artwork.id}`:null,alt:artwork?`${artwork.name} — original NFTree artwork (still image)`:''};
   };
   let timer;try{metadata=await Promise.race([work(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),21000);})]);complete=true;}finally{clearTimeout(timer);}
  }catch{/* The browser gallery can still load even when preview services are unavailable. */}
 }
 const html=galleryMetadata(await template,metadata);
 return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','vary':'User-Agent','cache-control':complete?'public,max-age=60':'no-store'}});
};
