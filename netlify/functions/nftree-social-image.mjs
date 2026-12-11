import sharp from 'sharp';
import artwork from './nftree-artwork.mjs';
export default async request=>{
 if(!['GET','HEAD'].includes(request.method))return new Response('Use GET',{status:405});
 const source=await artwork(new Request(request.url,{method:'GET'}));if(!source.ok)return source;
 if(!source.headers.get('content-type')?.startsWith('image/'))return new Response('No still image available',{status:422});
 try{const image=await sharp(Buffer.from(await source.arrayBuffer()),{limitInputPixels:40000000}).rotate().resize(1200,630,{fit:'contain',background:'#08151b'}).jpeg({quality:88}).toBuffer();return new Response(request.method==='HEAD'?null:image,{headers:{'content-type':'image/jpeg','cache-control':'public,max-age=3600','x-content-type-options':'nosniff'}});}catch{return new Response('Artwork preview unavailable',{status:422});}
};
