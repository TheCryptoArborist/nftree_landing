import {market,listing,id} from '../public/marketplace/paused-listing.js';
import {allocation} from '../public/marketplace/allocation.js';
import {consentText} from '../public/marketplace/enrollment-message.js';
const ok=x=>{if(!x)throw Error('Enrollment on hold')};
export {consentText};
export function pilotTerms(policy,proof,snapshot){
 consentText(policy);
 const {buyer,recipient,mode,until}=policy;
 const {state,rows,item,time,checkpoint}=snapshot;
 ok(Number.isSafeInteger(checkpoint)&&Number.isSafeInteger(time)&&Math.abs(time-Date.now())<60000&&
    time<until&&until-time<=900000&&item.id===id&&item.listing===listing&&item.price==='25000000000');
 ok(state.id===market&&state.paused===true&&state.consents===15&&state.generation==='1'&&state.serial==='1'&&
    state.resume_until==='0'&&state.admitted.size==='1'&&['members','pending','plans'].every(k=>state[k].size==='0'));
 ok(rows.buyer===null&&rows.pending===null);
 if(mode==='direct')ok(proof===null);
 else ok(proof?.buyer===buyer&&proof.root===buyer&&proof.recipient===recipient&&rows.referrer===null&&rows.root===null);
 return Object.freeze({buyer,root:buyer,recipient,until,checkpoint,serial:'2',market,listing,
   referralMist:allocation(item.price,mode==='referred').referral,previewOnly:true,payments:false});
}

// A signature for the public eligibility check cannot grant enrollment consent.
// Only trusted server adapters may supply the proof and snapshot.
export async function reviewConsent(policy,signature,verify,load){
 const fixed=Object.freeze({...policy});
 ok(typeof signature==='string'&&signature.length>0&&signature.length<=10000);
 ok(await verify(consentText(fixed),signature,fixed.buyer)===true);
 const {proof,snapshot}=await load(fixed.buyer);
 return pilotTerms(fixed,proof,snapshot);
}
