import {createHmac,timingSafeEqual,randomBytes} from 'node:crypto';
import {admin} from '../public/marketplace/admin/model.js';
import {adminText} from '../public/marketplace/enrollment-message.js';
import {consentText,pilotTerms,reviewConsent} from './enrollment-pilot.mjs';
import {referral,snapshot} from './buyer-review.mjs';

const check=value=>{if(!value)throw Error('Review unavailable')};
function policy(nonce,until){
 const {NFTREE_PILOT_BUYER:buyer,NFTREE_PILOT_REFERRER:recipient,NFTREE_RECEIPT_KEY:key}=process.env;
 check(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key));
 const terms={buyer,recipient,mode:'referred',nonce,until};
 consentText(terms);
 return terms;
}
function receipt(p){
 const mac=createHmac('sha256',Buffer.from(process.env.NFTREE_RECEIPT_KEY,'hex'))
   .update('NFTree.net/verified-consent/v1\n'+consentText(p)).digest('hex');
 return ['NFT2501',p.until,p.nonce,mac].join('.');
}
export function offer(wallet,proof,view){
 try{
   const p=policy(randomBytes(32).toString('hex'),Math.min(Date.now(),view.time)+840000);
   check(wallet===p.buyer);
   pilotTerms(p,proof,view);
   return p;
 } catch {return null;}
}
export function loadEnrollment(pool,client){
 return async buyer=>{
   const proof=await referral(pool(),client,buyer);
   check(proof?.root===buyer);
   return {proof,snapshot:await snapshot(buyer,proof)};
 };
}
export async function issue(input,verify,load){
 const p=policy(input.nonce,input.until);
 check(input.wallet===p.buyer);
 await reviewConsent(p,input.signature,verify,load);
 return {receipt:receipt(p),payments:false,network:'sui:mainnet'};
}
export async function inspect(input,verify,load){
 const {receipt:token,signature,time}=input;
 check(typeof token==='string'&&typeof signature==='string'&&signature.length<=10000);
 const message=adminText(token,time);
 const [,until,nonce]=token.split('.');
 const p=policy(nonce,Number(until));
 check(timingSafeEqual(Buffer.from(receipt(p)),Buffer.from(token)));
 check(await verify(message,signature,admin)===true);
 const data=await load(p.buyer);
 const plan=pilotTerms(p,data.proof,data.snapshot);
 adminText(token,time);
 return {...plan,nonce,admin,paused:true,expires:Math.min(p.until,data.snapshot.time+60000)};
}
