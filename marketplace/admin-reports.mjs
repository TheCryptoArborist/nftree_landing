import {createHash} from 'node:crypto';
import {adminOrigin,reportMessage} from '../public/marketplace/admin-report.js';
import {ledgerSnapshot,unresolvedReviews} from './pool-dashboard.mjs';

async function snapshot(getDatabase,wallet,purpose){
 const client=await getDatabase().pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await client.query("SET LOCAL statement_timeout = '8s'");
  if(purpose==='poolLedger'){
   const snapshot=await ledgerSnapshot(client,wallet);
   if(snapshot.available)snapshot.unresolved=await unresolvedReviews(client,wallet);
   return snapshot;
  }
  const {rows}=await client.query('SELECT role_id,wallet,max(verified_at) AS verified_at FROM public.nftree_payout_evidence GROUP BY role_id,wallet');
  return {records:rows};
 }finally{
  try{await client.query('ROLLBACK')}finally{client.release()}
 }
}

const reply=(status,data=null)=>Response.json(data,{status,headers:{
 'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function handleReport(request,{getDatabase,getStore,verify}){
 if(request.method!=='POST'||new URL(request.url).origin!==adminOrigin||
    request.headers.get('origin')!==adminOrigin||request.headers.get('content-type')!=='application/json')return reply(403);
 let wallet,purpose,message;
 try{
  const body=await request.text();
  if(body.length>9500)return reply(413);
  const proof=JSON.parse(body);
  ({wallet,purpose}=proof);
  message=reportMessage(proof);
  const valid=()=>proof.time<=Date.now()+15000 && Date.now()<proof.time+120000;
  if(!valid()||typeof proof.signature!=='string'||proof.signature.length>8192||
     !await verify(new TextEncoder().encode(message),proof.signature,{address:wallet})||
     !valid())return reply(403);
 }catch{return reply(403)}
 try{
  // Write only a hash marker for a verified request. Fail closed on duplicate or storage error.
  const store=getStore({name:'nftree-admin-read-once',consistency:'strong'});
  const key=createHash('sha256').update(message).digest('hex');
  const claim=await store.set(key,'1',{onlyIfNew:true});
  if(claim.modified!==true)return reply(409);
  const data=purpose==='payoutProof'?{verifiedAt:new Date().toISOString()}:await snapshot(getDatabase,wallet,purpose);
  return reply(200,{...data,network:'sui:mainnet',wallet,purpose,payments:false});
 }catch{return reply(503)}
}
