import {sha256} from '@noble/hashes/sha2.js';
import {toHex} from '@mysten/sui/utils';
import {suiLinkSeed,proofText} from '../../public/marketplace/protocol.js';
import {planMembers,reviewConfirmation} from '../../marketplace/dual-binding.mjs';
import {check,id} from '../two-wallet/model.mjs';
const enc=s=>new TextEncoder().encode(s);
const sign=(k,message)=>window.personal(k,message);

export async function exercise([root,linked,recipient]){
 const first=root,second=linked;
 const code=toHex(sha256(enc(suiLinkSeed(recipient))));
 const now=Date.now();
 async function row(k){
  const buyer=k,nonce=id().slice(2),link=buyer!==root;
  // The original 2-minute signing opportunity ended over a month ago.
  const confirmed=now-35*86400000;
  const message=proofText({purpose:link?'link':'bind',wallet:buyer,root,code,recipient,nonce,
   expires:new Date(confirmed+120000).toISOString()});
  return {buyer,code,root_wallet:root,recipient,nonce,message,network:'sui:mainnet',root_network:'sui:mainnet',
    confirmed_at:new Date(confirmed).toISOString(),buyer_signature:await sign(k,message),
    root_signature:link?await sign(first,message):null};
 }
 const source={permanent:true,root_wallet:root,code,wallet:recipient,address:recipient};
 const baseline={lookup:[source],proofs:[await row(first),await row(second)]};
 const fixture=data=>({async query(q,[who]){
   check(q.trimStart().startsWith('SELECT ')&&[root,linked].includes(who),'unexpected query');
   if(q.includes('FROM nftree_effective_bindings'))return {rows:data.lookup};
   check(q.includes('FROM nftree_buyer_bindings'),'unexpected proof query');
   return {rows:data.proofs.filter(p=>p.buyer===who||p.buyer===root)};
 }});
 const simulate=(data,read=async()=>null)=>planMembers(fixture(data),undefined,linked,read);
 const rows=await simulate(baseline);
 check(rows.length===2&&rows[0].buyer===root&&rows[1].buyer===linked&&rows.every(x=>x.root===root&&x.recipient===recipient),'ordering');
 const remaining=await simulate(baseline,async w=>w===root?rows[0]:null);
 check(remaining.length===1&&remaining[0].buyer===linked,'existing root');
 check(!(await simulate(baseline,async w=>rows.find(x=>x.buyer===w))).length,'duplicate');
 const direct=await simulate(baseline,async w=>({buyer:w,root:w,recipient:null}));
 check(direct.length===2,'future referral for earlier buyer');
 const rejected=[];
 for(const [name,edit,read] of [
  ['missing record',d=>d.lookup=[]],['duplicate',d=>d.lookup.push(source)],
  ['temporary',d=>d.lookup[0].permanent=false],['recipient swap',d=>d.lookup[0].address=id()],
  ['different root',d=>d.lookup[0].root_wallet=id()],['missing root',d=>d.proofs.shift()],
  ['wrong root signature',d=>d.proofs[1].root_signature=d.proofs[0].buyer_signature],
  ['wrong buyer signature',d=>d.proofs[1].buyer_signature=d.proofs[1].root_signature],
  ['late signature',d=>d.proofs[0].confirmed_at=new Date().toISOString()],
  ['conflicting on-chain record',()=>{},async w=>({buyer:w,root,recipient:id()})],
  ['chain read unavailable',()=>{},async()=>undefined]]){
   const d=structuredClone(baseline);edit(d);
   try{await simulate(d,read)}catch(e){
    if(/unexpected/.test(e.message))throw e;
    rejected.push(name);continue;
   }
   throw Error(name+' accepted');
 }
 const confirm=(row,member,p,market,at)=>reviewConfirmation(fixture(baseline),undefined,row.buyer,
   async w=>member[w]??null,async()=>p,market,at);
 const pending={market:id(),...rows[1],generation:1,currentGeneration:1,serial:2,until:now+60000};
 for(const [label,changes,member] of [
   ['absent root approval',{},{}],['redirect before second signature',{recipient:id()}],
   ['stale proposal',{generation:2}],['expired proposal',{until:now}],['wrong market',{market:id()}]]){
   try{await confirm(rows[1],member??{[root]:rows[0]},{...pending,...changes},pending.market,now)}
   catch(e){if(e.message!=='Hold referral for review')throw e;rejected.push(label);continue}
   throw Error(label+' accepted');
 }
 return {rows,confirm,report:{verified:['35-day-old permanent enrollment','root before linked wallet','skip existing root',
  'skip already confirmed pair','transition from direct'],rejected}};
}
