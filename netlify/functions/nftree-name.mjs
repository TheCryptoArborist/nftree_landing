import {SuiGrpcClient} from '@mysten/sui/grpc';
import {normalizeName} from '../../public/suins-names.js';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:'https://fullnode.mainnet.sui.io:443'});
export default async request=>{
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
 if(request.method!=='GET')return reply({error:'Use GET.'},405);
 const name=normalizeName(new URL(request.url).searchParams.get('name'));if(!name)return reply({error:'Enter a valid SuiNS name.'},400);
 try{
  const result=await client.resolveNameServiceAddress({name,signal:AbortSignal.timeout(10000)});
  if(!/^0x[a-f0-9]{64}$/i.test(result.address||''))return reply({error:'This name has no active wallet address. It may be unregistered, expired, or not configured.'},404);
  return reply({name,address:result.address.toLowerCase()});
 }catch(error){const missing=error?.code===5||error?.code==='NOT_FOUND';return reply({error:missing?'This SuiNS name was not found or has expired.':'SuiNS lookup is unavailable. Please try again.'},missing?404:503);}
};
