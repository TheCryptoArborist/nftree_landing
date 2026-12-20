// Bundle a disposable copy with the two launch constants replaced in memory.
// Only synthetic inputs. No injected wallet or live calls.
import {pilotBuyer,pilotFingerprint,pairFingerprint,accepting} from '../../public/marketplace/pool-pilot.js';
import {reservePilot} from '../../marketplace/pool-admission.mjs';
import {reviewMint} from '../../public/marketplace/pool-mint.js';
import {allocation,poolPrice} from '../../public/marketplace/allocation.js';
import {suiLinkSeed} from '../../public/marketplace/protocol.js';
import {pendingSale,rememberSale} from '../../public/marketplace/pool-capture.js';
export async function run(){
 if(location.origin!=='https://nftree.net'||window.top!==window||!window.__pilotTest)throw Error('Fixture only');
 const results=[];
 const ok=(value,title)=>{if(!value)throw Error(title);results.push(title)};
 async function denied(fn,title){let rejected=false;try{await fn()}catch{rejected=true}ok(rejected,title)}
 const buyer='0x'+'a'.repeat(64),recipient='0x'+'b'.repeat(64),digest='C'.repeat(44);
 const now=Date.now();
 const plan={start:now-30000,end:now+900000,paused:false,buyerHash:await pilotFingerprint(buyer),pairHash:await pairFingerprint(buyer,recipient),payments:false};
 await denied(()=>pilotBuyer(buyer,null),'Unconfigured pilot blocked');
 window.__pilotTest.plan=plan;
 ok(await pilotBuyer(buyer),'Approved buyer');
 ok(!await pilotBuyer(recipient),'Other wallet excluded');
 await denied(()=>pilotBuyer(buyer,{...plan,payments:true}),'Payment flag rejected');
 await denied(()=>pilotBuyer(buyer,{...plan,end:now+3600001}),'Overlong window rejected');
 ok(!accepting(plan,plan.start-1)&&accepting(plan,plan.start),'Start boundary');
 ok(!accepting(plan,plan.end-119999)&&accepting(plan,plan.end-120000),'Consent fits before close');
 const row={buyer,recipient,checked_at:new Date(now),accepted_at:new Date(now-1),expires_at:new Date(now+90000),used:false};
 const statements=[];
 const reserve=(overrides={},to=recipient)=>reservePilot({query:async sql=>{statements.push(sql);return {rows:[{...row,...overrides}]}}},buyer,to,digest);
 await denied(()=>pilotBuyer(buyer,{...plan,pairHash:null}),'Missing pair configuration blocked');
 await denied(()=>pairFingerprint(buyer,buyer),'Self pairing blocked');
 const other='0x'+'d'.repeat(64);
 await denied(()=>reserve({recipient:other},other),'Wrong valid recipient rejected by admission');
 ok(statements.length===0,'Wrong pair stopped before database reservation');
 await reserve();
 ok(statements.length===2&&statements[0].includes('pg_advisory_xact_lock'),'Lock requested before prior review check');
 await denied(()=>reserve({used:true}),'Second signed review blocked');
 await denied(()=>reserve({},null),'No bound referrer blocked');
 await denied(()=>reserve({},buyer),'Self referral blocked');
 await denied(()=>reserve({accepted_at:new Date(plan.start-1)}),'Earlier consent rejected');
 await denied(()=>reserve({expires_at:new Date(plan.end+1)}),'Late expiry rejected');
 await denied(()=>reserve({checked_at:new Date(plan.end)}),'Closed window rejected');
 await denied(()=>reserve({recipient:buyer}),'Changed recipient rejected');
 const split=allocation(poolPrice,true);
 ok(split.referral==='1000000000'&&split.project==='2750000000'&&split.treasury==='20000000000'&&split.donation==='1250000000','Exact 4% and 25 SUI split');
 const code=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(suiLinkSeed(recipient)))),b=>b.toString(16).padStart(2,'0')).join('');
 let binding={code:null,recipient:null},calls=[];
 const orig=window.fetch;
 const el=id=>document.getElementById('pool'+id);
 const open=pilot=>reviewMint({wallet:buyer,current:()=>true,price:'25 SUI',pilot,sign:async()=>({signature:'fixture'})});
 try{
  window.fetch=async(path,opts)=>{
   if(path!=='/.netlify/functions/nftree-partners')throw Error('Unexpected route');
   const {action}=JSON.parse(opts.body);calls.push(action);
   const reply={network:'sui:mainnet',wallet:buyer,payments:false};
   if(action==='challenge')Object.assign(reply,{purpose:'poolPreview',code:null,nonce:'a'.repeat(64),expires:new Date(Date.now()+60000).toISOString()});
   else if(action==='verify')reply.binding=binding;
   else if(action==='poolReceipt')Object.assign(reply,{digest,recorded:true});
   else throw Error('Unexpected action');
   return Response.json(reply);
  };
  let dialog=open(true);
  ok(el('Continue').disabled&&el('Notice').textContent.includes('Payouts are disabled'),'Pilot disclosure and initial lock');
  await el('Check').onclick();
  ok(el('Continue').disabled&&!el('Address').textContent,'Unbound buyer stopped before signing');
  const otherCode=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(suiLinkSeed(other)))),b=>b.toString(16).padStart(2,'0')).join('');
  binding={code:otherCode,recipient:other};
  await el('Check').onclick();
  ok(el('Continue').disabled&&el('Status').textContent.includes('binding is unchanged'),'Different valid permanent referral blocked');
  binding={code,recipient};
  await el('Check').onclick();
  ok(!el('Continue').disabled&&el('Address').textContent===recipient,'Permanent referral displayed');
  el('Continue').click();ok((await dialog).recipient===recipient,'Correct recipient passed to review');
  plan.paused=true;
  await denied(()=>reserve(),'Paused consent blocked');
  dialog=open(true);
  ok(el('Continue').disabled&&el('Check').disabled,'Paused checkout locked');
  el('Close').click();await dialog;
  rememberSale(buyer,digest);
  dialog=open(true);await el('Check').onclick();
  ok(el('Continue').disabled&&!pendingSale(buyer)&&calls.at(-1)==='poolReceipt','Receipt recovery during pause');
  el('Close').click();await dialog;
  dialog=open(false);
  ok(!el('Continue').disabled&&el('Continue').textContent==='Continue without commission'&&!el('Notice').textContent.includes('pilot'),'Normal mint copy restored');
  el('Close').click();await dialog;
  ok(calls.join(',')==='challenge,verify,challenge,verify,challenge,verify,poolReceipt','No submission or settlement requested');
 }finally{window.fetch=orig;el('Review').close()}
 return {origin:location.origin,checked:new Date().toISOString(),checks:results};
}
