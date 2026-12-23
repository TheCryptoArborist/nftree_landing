import {checkoutContext} from '../../src/checkout-context.js';
import {attachReview,reviewCheckout} from '../../src/automatic-checkout.js';
import {reconcile} from '../../marketplace/verify-sale.mjs';
import {destinations} from '../../public/marketplace/allocation.js';
import {pausedListing} from '../../public/marketplace/paused-listing.js';
const assert=x=>{if(!x)throw Error('Rehearsal mismatch')};
export async function run(pins,buyer,panel){
 const item=await pausedListing();
 const dialog=document.querySelector('#detail');
 assert(dialog.open&&dialog.querySelector('#title').textContent.includes(item.number)&&
   dialog.querySelector('#actions button:disabled'));
 const current=()=>checkoutContext(panel,buyer,'sui:mainnet','official');
 for(const source of ['external','tradeport','community','original-pool']){
   let refused=false;
   try{await reviewCheckout(pins,()=>({...current(),source}))}catch(error){refused=error.message==='Check invitation'}
   assert(refused);
 }
 const quote=await attachReview(dialog,pins,current);
 const {order}=quote;
 assert(quote.kind().length>0);
 // Use a real fixture signature for the stale-generation test.
 const original=await fetch('/.netlify/functions/nftree-quote',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({invite:current().invite})}).then(r=>r.json());
 assert(original.terms.generation===pins.generation);
 let stale=false;
 try{await reviewCheckout({...pins,generation:'3'},current,undefined,{quote:async()=>original})}
 catch(error){stale=error.message==='Checkout disabled'}
 assert(stale);
 const referred=order.recipient!==null;
 const [a,b,c,d]=destinations;
 const dev=referred?'1375000000':'1875000000';
 const payouts=[[0,a,'20000000000'],[1,b,'1250000000'],[3,c,dev],[4,d,dev]];
 if(referred)payouts.push([2,order.recipient,'1000000000']);
 assert(payouts.reduce((n,x)=>n+BigInt(x[2]),0n)===BigInt(order.price));
 const receipt={source:'official',digest:'fixture-only',finalized:true,success:true,deliveredId:item.id,deliveredTo:buyer,
  paid:item.price,sale:{...order},payouts:payouts.map(([leg,recipient,amount])=>({listing:order.listing,leg,recipient,amount}))};
 const saved=new Map();
 function once(listing,digest){
  if(saved.has(listing)){assert(saved.get(listing)===digest);return false}
  saved.set(listing,digest);return true;
 }
 const settle=r=>reconcile(order,receipt.digest,async()=>r,once);
 let rejects=0;
 for(const bad of [{source:'tradeport'},{finalized:false},{deliveredTo:a},{paid:'1'},{payouts:receipt.payouts.slice(1)},
   {payouts:receipt.payouts.map(p=>p.leg===3?{...p,amount:'1'}:p)}]){
  try{await settle({...receipt,...bad})}catch{rejects++}
 }
 assert(rejects===6&&saved.size===0&&await settle(receipt)&&!(await settle(receipt))&&saved.size===1);
 buyer=a;
 try{quote.kind()}catch{rejects++}
 assert(rejects===7);
 return {recipient:order.recipient,split:quote.split,rejects,recorded:saved.size};
}

import {poolReview} from '../../src/automatic-pool.js';
export async function runPool(panel,buyer){
 const current=()=>checkoutContext(panel,buyer,'sui:mainnet','original-pool');
 let result,requests=0;
 const prepare=async body=>{
   requests++;
   const response=await fetch('/.netlify/functions/fixture-pool',{method:'POST',body:JSON.stringify(body)});
   result=await response.json();
   return result.terms;
 };
 for(const source of ['tradeport','external','community','official']){
   let denied=false;
   try{await poolReview(()=>({...current(),source}),prepare)}catch{denied=true}
   assert(denied&&requests===0);
 }
 const split=await poolReview(current,prepare);
 assert(requests===1&&result.amount===split.referral);
 return {recipient:result.terms.recipient,split,records:result.records,refusals:result.refusals,status:result.status};
}

import {slushSession} from '../../src/slush-referral-session.js';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
export async function browserLogin(){
 const key=new Ed25519Keypair(),buyer=key.toSuiAddress();
 let network='sui:mainnet';
 const current=()=>({buyer,network,walletName:'Slush'});
 let interrupt=false;
 const adapter={async signCheckoutLogin({accountAddress,walletName,message}){
  assert(accountAddress===buyer&&walletName==='Slush');
  if(interrupt)window.dispatchEvent(new CustomEvent('nftree:account',{detail:null}));
  return key.signPersonalMessage(new TextEncoder().encode(message));
 }};
 const service=slushSession(current,adapter);
 assert(await service.login()===buyer);
 assert(!document.cookie.includes('__Host-nftree-review'));
 network='sui:testnet';
 await service.quote(null).then(()=>assert(false),()=>{});
 await service.logout();
 service.dispose();
 network='sui:mainnet';
 const switched=slushSession(current,adapter);
 interrupt=true;
 await switched.login().then(()=>assert(false),()=>{});
 await switched.logout();
 return 'Slush adapter with disposable key, hidden cookie, network change, logout and interrupted account switch passed';
}

import {mountCheckoutLogin} from '../../src/checkout-login.js';
import {getWallets} from '@mysten/wallet-standard';
export async function signInPanel(pins,source,invite){
 const key=new Ed25519Keypair(),buyer=key.toSuiAddress(),network='sui:mainnet';
 const account={address:buyer,chains:[network],features:['sui:signPersonalMessage'],publicKey:key.getPublicKey().toRawBytes()};
 const registry=getWallets();
 assert(registry.get().length===0);
 registry.register({name:'Slush',accounts:[account],chains:[network],version:'1.0.0',features:{
  'standard:connect':{connect:async()=>({accounts:[account]})},
  'sui:signAndExecuteTransaction':{signAndExecuteTransaction:()=>{throw Error('Forbidden')}},
  'sui:signPersonalMessage':{signPersonalMessage:async input=>{
   assert(input.account===account&&new TextDecoder().decode(input.message).startsWith('NFTree.net | Wallet sign-in'));
   return key.signPersonalMessage(input.message);
  }}
 }});
 await import('../../src/wallet-mint.js');
 const {walletName,account:connected}=await window.NFTreeWalletMint.connectWallet({walletName:'Slush'});
 assert(connected===buyer);
 const shopping={state:'saved',wallet:buyer,code:invite};
 const current=()=>({buyer,walletName,network,source,invite,shopping,revision:shopping});
 const dialog=document.querySelector(source==='official'?'#detail':'#poolReview');
 mountCheckoutLogin({dialog,current,pins});
}
