// In-memory behavior model only. No RPC, wallet extension, or transaction execution.
import {Ed25519Keypair,Ed25519PublicKey} from '@mysten/sui/keypairs/ed25519';
import {Transaction} from '@mysten/sui/transactions';
import {fromHex,toHex} from '@mysten/sui/utils';
import {payouts,destinations} from '../../public/marketplace/allocation.js';

export function check(ok,reason){if(!ok)throw Error(reason)}
export const id=()=> '0x'+toHex(crypto.getRandomValues(new Uint8Array(32)));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const account=new Map();
export function init(){
 check(location.origin==='https://admin.nftree.net'&&window===top,'origin');
 const k=Ed25519Keypair.generate();
 account.set(k.toSuiAddress(),k);
 return {address:k.toSuiAddress(),pub:toHex(k.getPublicKey().toRawBytes())};
}
async function bytes(address,body){
 // Deliberately non-executable. No gas objects, zero budget, expired epoch and dummy package.
 const t=new Transaction();
 t.setSender(address);t.setGasBudget(0);t.setGasPrice(1);t.setGasPayment([]);t.setExpiration({Epoch:0});
 t.moveCall({target:'0x0::nftree_rehearsal::fixture',arguments:[t.pure.string(JSON.stringify(body))]});
 return t.build();
}
export async function sign(address,body){
 const key=account.get(address);
 check(key&&body.domain==='NFTree simulated only','test key');
 return {address,body,signature:(await key.signTransaction(await bytes(address,body))).signature};
}
export function market({owner,dev,singleAdmin=false,identities,items,registry,marketId,time}){
 check(singleAdmin ? dev===undefined : owner!==dev,'operator configuration');
 let state={halted:true,epoch:0,used:{},rows:{},holders:Object.fromEntries(items.map(i=>[i,owner])),
   funds:Object.fromEntries(identities.map(k=>[k.address,'200000000000'])),sales:[]};
 const members=structuredClone(registry);
 const keys=new Map(identities.map(k=>[k.address,new Ed25519PublicKey(fromHex(k.pub))]));
 function credit(d,to,n){d.funds[to]=String(BigInt(d.funds[to]??0)+BigInt(n))}
 function apply(d,sender,b,fail){
  const {action,terms:x}=b;
  check(b.domain==='NFTree simulated only'&&b.market===marketId,'market');
  check(b.epoch===d.epoch,'stale epoch');
  check(b.until>time.now && b.until<=time.now+120000,'expiry');
  check(!d.used[b.nonce],'replay');
  d.used[b.nonce]=true;
  const admin=sender===owner||(!singleAdmin&&sender===dev);
  if(action==='pause'){
   check(admin,'operator');d.halted=true;d.epoch++;return;
  }
  if(action==='resume'||action==='list'||action==='reprice'){
   check(admin,'operator');
   const row=d.rows[x.id];
   if(action==='resume')check(d.halted,'already open');
   else{
    check(items.includes(x.id)&&x.returnTo===owner&&x.evidence===items.indexOf(x.id)+1,'provenance');
    check(typeof x.price==='string'&&/^[1-9]\d{0,19}$/.test(x.price)&&BigInt(x.price)<2n**64n&&BigInt(x.price)%200n===0n,'price');
    if(action==='list'){
     const expired=row?.status==='approved'&&(row.until<=time.now||row.epoch!==d.epoch);
     check((!row||expired)&&d.holders[x.id]===owner&&x.revision===(row?.revision??0)+1,'custody');
    }
    else check(row?.status==='open'&&x.revision===row.revision+1,'revision');
   }
   // Preserve the earlier two-wallet model only for historical comparisons.
   if(!singleAdmin){
   const slot=action==='resume'?'resume':x.id;
   const pending=d.pending??={};
   const prior=pending[slot];
   if(!prior||prior.epoch!==d.epoch||prior.until<=time.now){
    pending[slot]={sender,action,terms:x,epoch:b.epoch,until:b.until};return;
   }
   check(prior.sender!==sender,'duplicate operator');
   check(action===prior.action&&equal(prior.terms,x)&&prior.until===b.until,'different proposal');
   delete pending[slot];
   }
   if(action==='resume'){d.halted=false;return}
   d.rows[x.id]={...x,status:action==='list'?'approved':'open',until:b.until,epoch:d.epoch};
   return;
  }
  const row=d.rows[x.id];
  if(action==='deposit'){
   check(sender===owner,'owner only');
   check(row?.status==='approved'&&row.until>time.now&&row.epoch===d.epoch&&d.holders[x.id]===owner,'approval');
   check(row.revision===x.revision&&row.price===x.price&&row.evidence===x.evidence&&x.returnTo===owner,'deposit terms');
   d.holders[x.id]=marketId;row.status='open';return;
  }
  if(action==='cancel'){
   check(sender===owner,'owner only');
   check(row?.status==='open'&&x.returnTo===owner,'return address');
   row.status='cancelled';d.holders[x.id]=owner;return;
  }
  check(action==='buy','action');
  check(!d.halted,'paused');
  check(row?.status==='open'&&d.holders[x.id]===marketId,'unavailable');
  check(row.revision===x.revision&&row.price===x.payment,'quote');
  const person=members[sender];
  check(person&&(person.permanent===true||person.validUntil>time.now),'eligibility');
  const root=members[person.root];
  check(root&&root.root===person.root&&(root.permanent===true||root.validUntil>time.now),'root');
  check(root.ref===null||(/^0x[a-f0-9]{64}$/.test(root.ref)&&root.ref!==sender&&
    root.ref!==person.root&&members[root.ref]?.root!==person.root),'self referral');
  check(Object.hasOwn(x,'expectedRef')&&x.expectedRef===root.ref,'referral mismatch');
  check(BigInt(d.funds[sender])>=BigInt(row.price),'balance');
  const legs=payouts(row.price,root.ref);
  credit(d,sender,-BigInt(row.price));
  for(const leg of legs)credit(d,leg.address,leg.amount);
  check(!fail,'delivery failure');
  d.holders[x.id]=sender;row.status='sold';
  d.sales.push({id:x.id,buyer:sender,price:row.price,legs});
 }
 return {snapshot:()=>structuredClone(state),async execute({address,body,signature},fail=false){
  const b=structuredClone(body),k=keys.get(address);
  check(k?.toSuiAddress()===address&&await k.verifyTransaction(await bytes(address,b),signature),'signature');
  // No await between reading state and committing. Aborts discard even partial credits.
  const next=structuredClone(state);apply(next,address,b,fail);state=next;
 }};
}
export {destinations};

export async function approvalSign(address,step){
 const key=account.get(address);
 check(key,'unshared account');
 const {draft}=await import('../permanent-pilot/approvals.mjs');
 const t=await draft(address,step);
 const wallet={name:'Slush fixture',features:{'sui:signTransaction':{version:'2.0.0',
   async signTransaction({account,chain,transaction}){
    check(account.address===address&&chain==='sui:mainnet','wrong account');
    const tx=Transaction.from(await transaction.toJSON());
    return key.signTransaction(await tx.build());
   }}}};
 return wallet.features['sui:signTransaction'].signTransaction({account:{address},chain:'sui:mainnet',transaction:t});
}

export async function personal(address,message){
 check(message.startsWith('NFTree.net | https://nftree.net | Sui mainnet'),'purpose');
 return (await account.get(address).signPersonalMessage(new TextEncoder().encode(message))).signature;
}
