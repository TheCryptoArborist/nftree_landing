// No transaction submission or treasury operations on this path.
import {reservePilot} from './pool-admission.mjs';
import {pilotBuyer,accepting} from '../public/marketplace/pool-pilot.js';
import {trackPoolSales} from '../public/marketplace/pool-capture.js';
import {prepare,accept,recordPoolSale,trackingReady,checkValidatorHead} from './pool-service.mjs';
import {validWallet,validCode} from '../public/marketplace/protocol.js';

import {validatorReader,readMainnet} from './pool-validator-reader.mjs';
// Mutually exclusive policies. No automatic fallback on missing or invalid evidence.
const enableValidatorReceipts=false;
let validated;
const sources=null;
export function poolReaders(){
 if(enableValidatorReceipts){
  if(!trackPoolSales||!trackingReady()||sources!==null)return null;
  validated??=validatorReader(readMainnet);
  return {validator:validated};
 }
 if(!trackingReady()||!Array.isArray(sources)||sources.length!==2)return null;
 const urls=sources.map(s=>new URL(s));
 if(urls.some(u=>u.protocol!=='https:'||u.username||u.password)||urls[0].hostname===urls[1].hostname)return null;
 const [read,witness]=urls.map(url=>async(query,variables)=>{
  const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(12000),redirect:'error',cache:'no-store'});
  if(!response.ok)throw Error('Unavailable chain evidence');
  return response.json();
 });
 return {read,witness};
}

export async function capturePool(ctx,input){
 const {db,client}=ctx;
 const {action,wallet,digest,bytes,nonce,expires,proof}=input;
 if(!trackingReady()||!validWallet(wallet)||typeof digest!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest))
  throw Error('Invalid purchase');
 if(!trackPoolSales||!await pilotBuyer(wallet))throw Error('Outside pilot');
 if(action==='poolReceipt'){
  const {rows:[review]}=await db.query('SELECT buyer FROM nftree_pool_reviews WHERE digest=$1 AND proof IS NOT NULL',[digest]);
  if(review?.buyer!==wallet)throw Error('No consent');
  await recordPoolSale(ctx,digest);
  return {digest,recorded:true};
 }
 if(!accepting()||action!=='poolConsent'||!validCode(nonce)||typeof bytes!=='string'||bytes.length>3500||
    typeof proof!=='string'||!proof.length||proof.length>8192||typeof expires!=='string'||
    new Date(expires).toISOString()!==expires||Date.parse(expires)<=Date.now()||Date.parse(expires)>Date.now()+120000)
  throw Error('Invalid review');
 // Never commit an unsigned or abandoned draft. Reconstruct the signed terms
 // from the purchase and authoritative binding, never from a supplied referrer.
 if(ctx.validator)await checkValidatorHead(ctx.validator);
 const connection=await db.connect();
 try{
  await connection.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  await connection.query("SET LOCAL lock_timeout = '2s'");
  const review=await prepare(connection,client,bytes,wallet,{nonce,expires});
  if(review.digest!==digest)throw Error('Purchase changed');
  await accept(connection,client,digest,proof);
  await reservePilot(connection,wallet,review.recipient,digest);
  await connection.query('COMMIT');
  return {digest,accepted:true};
 }catch(error){
  await connection.query('ROLLBACK');
  throw error;
 }finally{connection.release()}
}
