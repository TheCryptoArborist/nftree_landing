import {validWallet,validCode} from './protocol.js';

// No client storage, URL parameter or request can enroll a wallet.
// A reviewed release must pin one buyer fingerprint and UTC window.
export function pilotPlan(){return null;}
export async function pilotFingerprint(wallet){
 if(!validWallet(wallet))throw Error('Invalid Sui account.');
 const bytes=new TextEncoder().encode('NFTree.net/pool-pilot/v1/'+wallet);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
// A pilot invitation cannot override a verified permanent binding.
export async function pairFingerprint(buyer,recipient){
 if(!validWallet(buyer)||!validWallet(recipient)||buyer===recipient)throw Error('Two distinct Sui accounts required.');
 const bytes=new TextEncoder().encode('NFTree.net/pool-pair/v1/'+buyer+'/'+recipient);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function pilotPair(buyer,recipient,plan=pilotPlan()){
 return await pilotBuyer(buyer,plan)&&await pairFingerprint(buyer,recipient)===plan.pairHash;
}
export async function pilotBuyer(wallet,plan=pilotPlan()){
 if(!plan||!validCode(plan.buyerHash)||!validCode(plan.pairHash)||!Number.isSafeInteger(plan.start)||
    !Number.isSafeInteger(plan.end)||plan.start<=0||plan.end<=plan.start||
    plan.end-plan.start>3600000||plan.payments!==false)
   throw Error('Pool pilot unavailable. No purchase was started.');
 return await pilotFingerprint(wallet)===plan.buyerHash;
}
export function accepting(plan=pilotPlan(),now=Date.now()){
 return !!plan&&plan.paused===false&&now>=plan.start&&now+120000<=plan.end;
}
