import {simulatePool} from './auto-pool-fixture.mjs';
// Private pipe for the NFTree.net browser rehearsal. No network listener.
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {toHex} from '@mysten/sui/utils';
import {quoteService} from '../../marketplace/quote-service.mjs';
import {market,listing,id} from '../../public/marketplace/paused-listing.js';
import {suiLinkSeed} from '../../public/marketplace/protocol.js';
const key=new Ed25519Keypair(),addr=c=>'0x'+c.repeat(64);
const pins={packageId:addr('d'),publicKey:[...key.getPublicKey().toRawBytes()],generation:'2',marketVersion:'1',listingVersion:'1'};
const buyer=addr('c'),first=addr('a'),second=addr('b');
const code=w=>createHash('sha256').update(suiLinkSeed(w)).digest('hex');
console.log(JSON.stringify(pins));
for await(const line of createInterface({input:process.stdin})){
 const {mode,body,origin,isPool}=JSON.parse(line);
 if(JSON.parse(line).auth){
  const {browserAuth}=await import('./treasury-fixture.mjs');
  const res=await browserAuth({pins,origin,body,cookie:JSON.parse(line).cookie});
  console.log(JSON.stringify({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()}));
  continue;
 }
 const pool={connect:async()=>({
  async query(sql,args){
   if(['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY','COMMIT','ROLLBACK'].includes(sql))return;
   if(sql.startsWith('SELECT DISTINCT r.recipient')||sql.startsWith('SELECT permanent'))return {rows:[]};
   if(sql.startsWith('SELECT w.address'))return {rows:[first,second,buyer].filter(w=>(sql.includes('w.address=$1')?w:code(w))===args[0]).map(address=>({address}))};
   throw Error('Unexpected query');
  },release(){}
 })};
 const snapshot=async wallet=>({
  buyer:wallet,chain:'4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S',checkpoint:1,
  ...pins,key:mode==='rotated'?'':toHex(pins.publicKey),inCustody:mode!=='missing',legacyFrozen:true,
  view:{market,listing,original:id,generation:'2',revision:'1',price:'25000000000',time:Date.now(),consents:15,paused:mode==='paused'},
  member:mode==='self'?null:mode==='permanent'?{buyer,root:buyer,recipient:second}:null,pending:mode==='pending'?{}:null
 });
 if(JSON.parse(line).protected){
  const {browserReview}=await import('./treasury-fixture.mjs');
  const res=await browserReview({...JSON.parse(line),pins,key,first,code,snapshot});
  console.log(JSON.stringify({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()}));
  continue;
 }
 if(isPool){
  const result=await simulatePool({pool,snapshot,buyer,invite:JSON.parse(body).invite});
  if(process.env.NFTREE_TEST_SOCKET){const {trial}=await import("./treasury-fixture.mjs");console.error("Treasury",JSON.stringify(await trial({pins,key,first,second,code,mode,snapshot,invite:JSON.parse(body).invite})));}
  console.log(JSON.stringify({status:200,headers:{'cache-control':'no-store','content-type':'application/json'},body:JSON.stringify(result)}));
  continue;
 }
 let reads=0;
 const shifting=async wallet=>{
  const state=await snapshot(wallet);
  if(++reads===2){
   if(mode==='bindingDuringQuote')state.member={buyer:wallet,root:wallet,recipient:second};
   if(mode==='pendingDuringQuote')state.pending={};
   if(mode==='pauseDuringQuote')state.view.paused=true;
   if(mode==='rotateDuringQuote')state.key='00'.repeat(32);
   if(mode==='advanceDuringQuote')state.view.generation='3';
   if(mode==='revisionDuringQuote')state.view.revision='2';
  }
  return state;
 };
 const handler=quoteService({pool,revalidate:async()=>true,saveQuote:async()=>{},pins,snapshot:shifting,sign:data=>key.sign(data),limit:()=>mode!=='limited',
  authenticate:()=>mode==='anonymous'?null:{buyer,network:'sui:mainnet',expires:Date.now()+30000}});
 const res=await handler(new Request('https://nftree.net/.netlify/functions/nftree-quote',
   {method:'POST',headers:{origin,'Content-Type':'application/json'},body}));
 if(mode.endsWith('DuringQuote')&&reads!==2)throw Error('Missing second snapshot');
 console.log(JSON.stringify({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()}));
}
