// Read only the public v3 Quick Match object. No wallet, caller-supplied IDs,
// transaction construction or configuration changes.
import {SuiGrpcClient} from '@mysten/sui/grpc';
const queueId='0xb380a69e611ad7636f2b7993fab6656c272c0802fd7a6ec35448a58956a0c38f';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL||'https://fullnode.mainnet.sui.io:443'});
const reply=(data,status)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Netlify-CDN-Cache-Control':'no-store'}});
export default async function handler(request){
 if(request.method!=='GET')return reply({error:'GET only'},405);
 try{
  const {object}=await client.getObject({objectId:queueId,include:{json:true,previousTransaction:true},signal:AbortSignal.timeout(4000)});
  const {objectId,version,previousTransaction,json}=object;
  if(objectId!==queueId||!version||!previousTransaction||!json||!Object.hasOwn(json,'waiting'))throw Error();
  return reply({objectId,version:String(version),previousTransaction,content:{fields:{
   target_growth:json.target_growth,waiting:json.waiting
  }}},200);
 }catch{return reply({error:'Queue read unavailable'},503)}
}
