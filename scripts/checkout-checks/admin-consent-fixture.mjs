// Local adapter for intercepted NFTree.net browser requests. Disposable keys only.
import {createInterface} from 'node:readline';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {admin} from '../../public/marketplace/admin/model.js';
import {offer,inspect,issue} from '../../marketplace/enrollment-review.mjs';
import {market,listing,id,validateListing} from '../../public/marketplace/paused-listing.js';
import {reviewMessage} from '../../public/marketplace/buyer-review.js';
import {adminText} from '../../public/marketplace/enrollment-message.js';
import handler from '../../netlify/functions/nftree-partners.mjs';
import assert from 'node:assert/strict';
const key=new Ed25519Keypair(),reviewer=new Ed25519Keypair();
const buyer=key.toSuiAddress(),recipient=new Ed25519Keypair().toSuiAddress();
process.env.NFTREE_PILOT_BUYER=buyer;
process.env.NFTREE_PILOT_REFERRER=recipient;
process.env.NFTREE_RECEIPT_KEY=randomBytes(32).toString('hex');
const capture=JSON.parse(readFileSync(process.argv[2]));
const cp=capture.data.checkpoint;
const view={state:cp.query.market.asMoveObject.contents.json,time:Date.parse(cp.timestamp),checkpoint:cp.sequenceNumber,
 item:validateListing(capture),rows:{buyer:null,pending:null,root:null,referrer:null}};
const proof={buyer,root:buyer,recipient};
const load=async()=>({proof,snapshot:view});
const verify=(text,signature,address)=>isValidPersonalMessageSignature(Buffer.from(text),signature,{address});
const sign=async(k,text)=>(await k.signPersonalMessage(Buffer.from(text))).signature;
const plan=offer(buyer,proof,view);
assert(plan);
assert(!offer(buyer,{...proof,root:recipient},view));
assert(!offer(buyer,null,view));
assert(!offer(buyer,proof,{...view,state:{...view.state,paused:false}}));
for(const [origin,action] of [['https://nftree.net','inspectEnrollment'],['https://admin.nftree.net','buyer2501'],['https://admin.nftree.net','inspectEnrollment']]){
 const res=await handler(new Request(origin+'/enrollment-review',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action})}),{ip:'test'});
 assert.equal(res.status,403);
}
console.log(JSON.stringify({buyer,admin}));
for await(const line of createInterface({input:process.stdin})){
 try{
 const t=JSON.parse(line);
 if(t.action==='buyer2501'){
 assert.equal(t.signature,reviewMessage(t));
 console.log(JSON.stringify({market,listing,id,network:'sui:mainnet',price:'25000000000',generation:'1',revision:'1',checkpoint:view.checkpoint,paused:true,payments:false,status:'referralPending',recipient:null,split:null,buyer,offer:plan,nonce:t.nonce,expires:Date.now()+45000}));
 }else if(t.action==='enrollmentConsent'){
 const input={...t,signature:await sign(key,t.signature)};
 await assert.rejects(issue({...input,nonce:'a'.repeat(64)},verify,load));
 await assert.rejects(issue(input,verify,async()=>({proof:{...proof,recipient:buyer},snapshot:view})));
 console.log(JSON.stringify(await issue(input,verify,load)));
 }else{
 assert.equal(t.action,'inspectEnrollment');
 assert.equal(t.signature,adminText(t.receipt,t.time));
 const data={...t,signature:await sign(reviewer,t.signature)};
 await assert.rejects(inspect(data,verify,load));
 const simulated=(msg,sig,address)=>address===admin&&verify(msg,sig,reviewer.toSuiAddress());
 const result=await inspect(data,simulated,load);
 await assert.rejects(inspect(data,simulated,async()=>({proof:null,snapshot:view})));
 console.log(JSON.stringify(result));
 }
 }catch(e){console.error(e.message.slice(0,60));console.log('null')}
}
