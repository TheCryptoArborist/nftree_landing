// No public handler, background timer, quote signer or payment sender.
import {referralGateway,expireSessions} from './referral-service.mjs';
import {sweep} from './treasury-worker.mjs';
import {officialReceipt} from './verified-sales.mjs';
import {isIP} from 'node:net';
const closed=()=>Response.json({error:'Unavailable'},{status:403,headers:{'Cache-Control':'private, no-store'}});
// Initial official launch surface. The caller supplies only server dependencies.
// No pool review, treasury approval or payment endpoint is reachable here.
export function officialGateway({pool,client,pins,snapshot,sign}){
 const handler=stagedGateway({pool,client,pins,snapshot,sign});
 return async(req,context)=>{
  if(!['wallet-session','quote'].some(path=>req.url==='https://nftree.net/.netlify/functions/nftree-'+path))
   return closed();
  return handler(req,context);
 };
}
export function stagedGateway(deps,review){
 return async(req,context)=>{
  const ip=context?.ip;
  if(!isIP(ip)||req.method!=='POST'||req.headers.get('origin')!=='https://nftree.net'||
     req.headers.get('content-type')!=='application/json'||
     !/^https:\/\/nftree\.net\/\.netlify\/functions\/nftree-(wallet-session|quote|pool-review|treasury-review)$/.test(req.url))
   return closed();
  try{
   if(!deps.pins&&!req.url.endsWith('/nftree-wallet-session'))return closed();
   return await referralGateway({...deps,clientAddress:()=>ip},review)(req);
  }catch{return closed()}
 };
}
// Public adapter is locked at source even if environment flags are changed.
export default async function disabled(){return closed()}
export function privateWorker(ctx){
 if(!ctx.read||!ctx.witness||ctx.read===ctx.witness)throw Error('Independent readers required');
 return Object.freeze({
  reconcilePool:(cursor='')=>sweep(ctx,cursor),
  reconcileOfficial:digest=>officialReceipt(ctx,digest)
 });
}
export async function summary(reader){
 const {rows}=await reader.query(`SELECT channel,state,count(*)::int AS count,
 coalesce(sum(verified_mist) FILTER(WHERE state='settled'),0)::text AS earned_mist
 FROM public.nftree_r2_status GROUP BY channel,state ORDER BY channel,state`);
 return rows;
}
export async function cleanup(gateway){await expireSessions(gateway)}
