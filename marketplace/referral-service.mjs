import {rememberQuote} from './verified-sales.mjs';
// Server-only factory. No Netlify handler, scheduler, wallet secrets or live pins.
import {createHash,randomBytes} from 'node:crypto';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {suiLinkSeed,validWallet,validCode} from '../public/marketplace/protocol.js';
import {poolConsent} from './pool-consent.mjs';
import {preparePool} from './automatic-pool.mjs';
import {walletAuth,sessionCurrent,authenticate as readSession} from './session-auth.mjs';
import {treasuryReview} from './treasury-authorization.mjs';
import {quoteService} from './quote-service.mjs';
const origin='https://nftree.net',network='sui:mainnet';
const hash=s=>createHash('sha256').update(s).digest('hex');
const headers={'Cache-Control':'private, no-store','Content-Type':'application/json'};
const check=x=>{if(!x)throw Error('Referral review unavailable')};
export async function atomic(pool,fn){
 const db=await pool.connect();
 let discard=false;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  const value=await fn(db);
  await db.query('COMMIT');
  return value;
 }catch(e){try{await db.query('ROLLBACK')}catch{discard=true}throw e}
 finally{db.release(discard)}
}
export async function verifyConsent(row,proof,client){
 check(typeof proof==='string'&&proof.length>0&&proof.length<=8192&&
  await isValidPersonalMessageSignature(new TextEncoder().encode(poolConsent(row)),proof,{address:row.buyer,client}));
}
export function referralService(deps,review=treasuryReview){
 const {pool,client,snapshot,limit,buildPoolDraft}=deps;
 const authenticate=req=>readSession(pool,req);
 const quote=deps.pins&&quoteService({...deps,authenticate,revalidate:(req,user)=>sessionCurrent(pool,req,user),saveQuote:(...args)=>rememberQuote(pool,...args)});
 return async req=>{
  try{
   check(req.method==='POST'&&req.headers.get('origin')===origin&&req.headers.get('content-type')==='application/json');
   if(req.url===origin+'/.netlify/functions/nftree-quote')return await quote(req);
   check(await limit(req)===true);
   if(req.url===origin+'/.netlify/functions/nftree-wallet-session'){
    const raw=await req.text();
    check(raw.length<=8500);
    return await atomic(pool,db=>walletAuth(db,req,client,JSON.parse(raw)));
   }
   if(req.url===origin+'/.netlify/functions/nftree-treasury-review'){
    const user=await authenticate(req);
    const raw=await req.text();
    check(raw.length<=8500);
    return Response.json(await atomic(pool,db=>review(db,user,JSON.parse(raw),client)),{headers});
   }
   check(req.url===origin+'/.netlify/functions/nftree-pool-review');
   const user=await authenticate(req);
   const raw=await req.text();
   check(raw.length<=8500);
   const body=JSON.parse(raw);
   const result=await atomic(pool,async db=>{
    if(body.action==='accept'){
     const {digest,proof}=body;
     check(Object.keys(body).length===3&&typeof digest==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest));
     const {rows:[row]}=await db.query(`SELECT r.* FROM nftree_pool_reviews r JOIN nftree_distribution_queue USING(digest)
      WHERE digest=$1 AND buyer=$2 AND proof IS NULL AND expires_at>clock_timestamp() FOR UPDATE OF r`,[digest,user.buyer]);
     check(row);
     await verifyConsent(row,proof,client);
     check(user.expires>Date.now()&&(await db.query(`UPDATE nftree_pool_reviews SET proof=$2,accepted_at=clock_timestamp()
      WHERE digest=$1 AND proof IS NULL AND expires_at>clock_timestamp()`,[digest,proof])).rowCount===1);
     return {digest,accepted:true};
    }
    const {invite}=body;
    check(raw===JSON.stringify({invite})&&(invite===null||validCode(invite)));
    const bytes=await buildPoolDraft(user.buyer);
    let review;
    const saveOnce=async t=>{
     const code=t.recipient?hash(suiLinkSeed(t.recipient)):null;
     const {rows:[row]}=await db.query(`INSERT INTO nftree_pool_reviews
       (digest,nonce,buyer,pool_id,code,recipient,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
       [t.digest,randomBytes(32).toString('hex'),t.buyer,t.pool,code,t.recipient,new Date(t.expires)]);
     await db.query('INSERT INTO nftree_distribution_queue(digest,checkpoint) VALUES($1,$2)',[t.digest,t.checkpoint]);
     review=poolConsent(row);
     return true;
    };
    const {terms,plan}=await preparePool({db,client,snapshot,authenticate:()=>user,saveOnce},bytes,invite);
    return {terms,plan,review,bytes};
   });
   return Response.json(result,{headers});
  }catch{return Response.json({error:'Refresh referral review'},{status:409,headers})}
 };
}

// Private integration boundary. Only use a trusted platform-supplied client address.
// No handler is exported from netlify/functions, and no live dependencies are supplied.
export function referralGateway(deps,review=treasuryReview){
 const {pool,clientAddress}=deps;
 async function limit(req){
  const address=clientAddress(req);
  check(typeof address==='string'&&address.length>0&&address.length<=64);
  const minute=Math.floor(Date.now()/60000);
  const bucket=hash('nftree-review/'+minute+'/'+address);
  const result=await pool.query(`INSERT INTO nftree_service_limits AS l VALUES($1,1,clock_timestamp()+interval '2 minutes')
   ON CONFLICT(bucket) DO UPDATE SET hits=l.hits+1 WHERE l.hits<40 RETURNING hits`,[bucket]);
  return result.rowCount===1;
 }
 return referralService({...deps,limit},review);
}
export async function expireSessions(db){
 for(const table of ['nftree_login_challenges','nftree_referral_sessions','nftree_service_limits']){
  await db.query('DELETE FROM '+table+' WHERE expires<=clock_timestamp()');
 }
}
