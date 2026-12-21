// Supply a captured NFTree.net Buyer2501 read-only GraphQL response as argv[2].
// Never call a wallet, database or remote API in the fixture cases.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {proofText,suiLinkSeed,SUI_NETWORK} from '../../public/marketplace/protocol.js';
import {reviewMessage,checkBuyerReview} from '../../public/marketplace/buyer-review.js';
import {moduleName} from '../../public/marketplace/paused-listing.js';
import {buyerReview} from '../../marketplace/buyer-review.mjs';
const base=JSON.parse(readFileSync(process.argv[2]));
const [key,parent,affiliate]=Array.from({length:3},()=>new Ed25519Keypair());
const [wallet,root,recipient]=[key,parent,affiliate].map(k=>k.toSuiAddress());
const code=createHash('sha256').update(suiLinkSeed(recipient)).digest('hex');
const nonce=()=>randomBytes(32).toString('hex');
const sign=async(k,text)=>(await k.signPersonalMessage(Buffer.from(text))).signature;
const verify=(text,sig,address)=>isValidPersonalMessageSignature(Buffer.from(text),sig,{address});
const ticket={wallet,nonce:nonce(),expires:Date.now()+110000};
ticket.signature=await sign(key,reviewMessage(ticket));
const records=[];
for(const k of [parent,key]){
  const buyer=k.toSuiAddress(),n=nonce();
  const message=proofText({wallet:buyer,root,purpose:k===parent?'bind':'link',code,recipient,nonce:n,expires:new Date(Date.now()+50000).toISOString()});
  records.push({buyer,root_wallet:root,root_network:SUI_NETWORK,code,recipient,nonce:n,message,
    confirmed_at:new Date(),buyer_signature:await sign(k,message),root_signature:await sign(parent,message)});
}
let bound=true,mode='empty',open=0;
const pool={async connect(){
  open++;
  let step=0;
  return {async query(sql,args){
    if(!step++)return assert.equal(sql,'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if(sql==='ROLLBACK'){step=-1;return;}
    assert.deepEqual(args,[wallet]);
    if(sql.startsWith('SELECT permanent '))return {rows:bound?[{permanent:true}]:[]};
    if(sql.startsWith('SELECT t.permanent'))return {rows:[{permanent:true,root_wallet:root,code,address:recipient,wallet:recipient}]};
    assert(sql.startsWith('SELECT p.*'));
    return {rows:records};
  },release(){assert.equal(step,-1);open--;}};
}};
globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://graphql.mainnet.sui.io/graphql');
  const {query}=JSON.parse(options.body);
  assert(query.startsWith('query Buyer2501')&&!query.includes('mutation'));
  const body=structuredClone(base),cp=body.data.checkpoint,q=cp.query;
  cp.timestamp=new Date(Date.now()-(mode==='stale'?90000:0)).toISOString();
  const state=q.market.asMoveObject.contents.json;
  if(mode==='unpaused')state.paused=false;
  if(mode==='price')q.listing.asMoveObject.contents.json.price='1';
  function member(alias,name,value){
    const address=query.split(alias+':object(address:"')[1].split('"')[0];
    state.members.size=String(Number(state.members.size)+1);
    q[alias]={address,owner:{address:{address:state.members.id}},asMoveObject:{contents:{
      type:{repr:'0x2::dynamic_field::Field<address,'+moduleName+'Member>'},json:{id:address,name,value}}}};
  }
  if(mode!=='empty'){
    if(bound){
      member('buyer',wallet,{root,recipient:mode==='wrong'?wallet:recipient});
      if(mode!=='missing')member('root',root,{root,recipient});
      if(mode==='loop')member('referrer',recipient,{root,recipient});
    }else member('buyer',wallet,{root:wallet,recipient:null,until:String(mode==='expired'?1:Date.now()+90000)});
  }
  return Response.json(body);
};
const run=async(input=ticket)=>checkBuyerReview(input,await buyerReview(input,verify,()=>pool));
const results={};
for(const [scenario,status] of Object.entries({empty:'referralPending',valid:'referred',wrong:'hold',missing:'hold',loop:'hold'})){
  mode=scenario;
  const result=await run();
  assert.equal(result.status,status);
  results[status]=result;
}
const good=results.referred;
assert.deepEqual(good.split,{treasury:'20000000000',donation:'1250000000',referral:'1000000000',developer:'1375000000',project:'2750000000'});
for(const changes of [{buyer:root},{nonce:nonce()},{payments:true},{paused:false},{expires:0},{recipient:wallet},{split:{...good.split,referral:'0'}}])
  assert.throws(()=>checkBuyerReview(ticket,{...good,...changes}));
for(mode of ['unpaused','price','stale'])await assert.rejects(run());
mode='valid';
await assert.rejects(run({...ticket,signature:await sign(parent,reviewMessage(ticket))}));
records[1].root_signature=records[1].buyer_signature;
await assert.rejects(run());
bound=false;
results.direct=await run();
assert.equal(results.direct.status,'direct');
assert.equal(results.direct.split.referral,'0');
mode='expired';
assert.equal((await run()).status,'hold');
mode='empty';
results.pending=await run();
assert.equal(results.pending.status,'pending');
assert.equal(open,0);
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(results));
console.log('PASS signed referral, direct, enrollment, conflicts, expiry, tampering and read-only rollback');
