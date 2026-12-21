import {id,check,market,destinations} from './model.mjs';
import {verifyReceipt} from '../../src/primary-review.js';
export {init,sign} from './model.mjs';
export const live=()=>verifyReceipt('CkKpztuRFSiczx6KwrFJhPrRBJ9d1vq2VEG4f5sT8JKb',AbortSignal.timeout(20000));
export async function run(identities){
 const [O,D,A,B,C,R,U,S,X,Y,Z]=identities.map(k=>k.address);
 const items=Array.from({length:8},id),marketId=id(),time={now:Date.now()};
 const entry=(root,ref)=>({root,ref,validUntil:time.now+300000});
 const registry={[A]:entry(A,R),[B]:entry(B,null),[C]:entry(A),[S]:entry(S,S),
  [X]:{...entry(X,R),validUntil:time.now-1},[Y]:entry(U),[Z]:entry(A)};
 const opts={owner:O,dev:D,identities,items,registry,marketId,time};
 const {execute,snapshot}=market(opts);
 const passes=[],blocked=[],sales=[];
 function pass(label,v){check(v,label);passes.push(label)}
 async function reject(label,msg,fn){
  const before=JSON.stringify(snapshot());
  try{await fn()}catch(e){
   check(e.message===msg,label+' unexpected '+e.message);
   check(JSON.stringify(snapshot())===before,label+' partial mutation');blocked.push(label);return;
  }
  throw Error(label+' accepted');
 }
 const seal=(who,action,terms={},over={})=>window.fixtureSign(who,{domain:'NFTree simulated only',
   market:marketId,epoch:snapshot().epoch,until:time.now+90000,action,terms,nonce:id(),...over});
 const doIt=async(...args)=>execute(await seal(...args));
 const terms=(i,price='25000000000',revision=1)=>({id:items[i],price,revision,returnTo:O,evidence:i+1});
 const quote=(i,expectedRef=R,payment='25000000000',revision=1)=>({id:items[i],expectedRef,payment,revision});
 const both=async(action,x)=>{await doIt(O,action,x);await doIt(D,action,x)};
 const list=async i=>{await both('list',terms(i));await doIt(O,'deposit',terms(i))};
 await reject('One address in both roles','distinct operators',()=>market({...opts,dev:O}));
 await reject('Outsider proposes','operator',()=>doIt(A,'list',terms(0)));
 await reject('Unreviewed inventory','provenance',()=>doIt(O,'list',{...terms(0),id:id()}));
 await reject('Wrong return address','provenance',()=>doIt(O,'list',{...terms(0),returnTo:D}));
 await reject('Zero price','price',()=>doIt(O,'list',terms(0,'0')));
 await reject('Unsplittable price','price',()=>doIt(O,'list',terms(0,'25000000001')));
 const proposal=await seal(O,'list',terms(0));
 await execute(proposal);
 await reject('Proposal replay','replay',()=>execute(proposal));
 await reject('Owner impersonates developer','Signature does not match public key',()=>execute({...proposal,address:D}));
 await reject('Duplicate approval','duplicate operator',()=>doIt(O,'list',terms(0)));
 await reject('Early deposit','approval',()=>doIt(O,'deposit',terms(0)));
 await reject('Different price','different proposal',()=>doIt(D,'list',terms(0,'24000000000')));
 await reject('Changed expiry','different proposal',()=>doIt(D,'list',terms(0),{until:time.now+80000}));
 await reject('Wrong market','market',()=>doIt(D,'list',terms(0),{market:id()}));
 await reject('Expired approval','expiry',()=>doIt(D,'list',terms(0),{until:time.now}));
 await doIt(D,'list',terms(0));
 pass('Two approvals leave item with owner',snapshot().holders[items[0]]===O);
 await reject('Developer deposits','owner only',()=>doIt(D,'deposit',terms(0)));
 await doIt(O,'deposit',terms(0));
 await reject('Duplicate deposit','approval',()=>doIt(O,'deposit',terms(0)));
 await reject('Paused checkout','paused',()=>doIt(A,'buy',quote(0)));
 await doIt(O,'resume');
 await reject('One vote to reopen','paused',()=>doIt(A,'buy',quote(0)));
 await doIt(D,'resume');
 for(let i=1;i<7;i++)await list(i);
 await both('list',terms(7));
 time.now+=90001;
 await reject('Expired deposit approval','approval',()=>doIt(O,'deposit',terms(7)));
 await reject('Expired revision reused','custody',()=>doIt(O,'list',terms(7)));
 const renewal=terms(7,'25000000000',2);
 await doIt(O,'list',renewal);
 await reject('One renewal vote','approval',()=>doIt(O,'deposit',renewal));
 await doIt(D,'list',renewal);
 await reject('Stale deposit after renewal','deposit terms',()=>doIt(O,'deposit',terms(7)));
 await doIt(O,'deposit',renewal);
 pass('Expired approval renewed by both operators',snapshot().rows[items[7]].status==='open');
 const old=await seal(A,'buy',quote(0));
 await doIt(D,'pause');
 await reject('Developer emergency stop','paused',()=>doIt(A,'buy',quote(0)));
 await reject('Developer withdraws','owner only',()=>doIt(D,'cancel',terms(6)));
 await reject('Cancellation redirected','return address',()=>doIt(O,'cancel',{...terms(6),returnTo:D}));
 await doIt(O,'cancel',terms(6));
 pass('Cancelled while paused to original owner',snapshot().holders[items[6]]===O);
 await both('resume');
 await reject('Pre-pause purchase','stale epoch',()=>execute(old));
 await reject('Cancelled listing','unavailable',()=>doIt(A,'buy',quote(6)));
 const price='42000000000',newPrice=terms(2,price,2);
 await doIt(D,'reprice',newPrice);
 pass('One vote preserves price',snapshot().rows[items[2]].price==='25000000000');
 await doIt(O,'reprice',newPrice);
 await reject('Outdated revision','quote',()=>doIt(C,'buy',quote(2,R,price,1)));
 await reject('Underpayment','quote',()=>doIt(C,'buy',quote(2,R,'25000000000',2)));
 await reject('Overpayment','quote',()=>doIt(B,'buy',quote(1,null,price)));
 await reject('Unknown buyer treated as direct','eligibility',()=>doIt(U,'buy',quote(0,null)));
 await reject('Expired attribution','eligibility',()=>doIt(X,'buy',quote(0)));
 await reject('Missing linked root','root',()=>doIt(Y,'buy',quote(0)));
 await reject('Self-referral','self referral',()=>doIt(S,'buy',quote(0,S)));
 await reject('Direct buyer adds a referrer','referral mismatch',()=>doIt(B,'buy',quote(1)));
 await reject('Referral removed','referral mismatch',()=>doIt(A,'buy',quote(0,null)));
 await reject('Referral redirected','referral mismatch',()=>doIt(A,'buy',quote(0,B)));
 await reject('Linked buyer bypass','referral mismatch',()=>doIt(C,'buy',quote(2,null,price,2)));
 const missing=quote(0);delete missing.expectedRef;
 await reject('Omitted referral field','referral mismatch',()=>doIt(A,'buy',missing));
 await both('reprice',terms(5,'201000000000',2));
 await reject('Insufficient balance','balance',()=>doIt(A,'buy',quote(5,R,'201000000000',2)));
 const first=await seal(A,'buy',quote(0));
 const altered=structuredClone(first);altered.body.terms.payment='1';
 await reject('Post-signature change','signature',()=>execute(altered));
 await reject('Forced delivery failure reverses all legs','delivery failure',()=>execute(first,true));
 function verify(label,i,who,amounts,prior){
  const after=snapshot(),sale=after.sales.at(-1),p=amounts.reduce((a,b)=>a+b,0n);
  const recipients=[destinations[0],destinations[1],R,destinations[2],destinations[3]];
  check(BigInt(sale.price)===p&&sale.buyer===who&&sale.id===items[i]&&after.holders[items[i]]===who&&
    BigInt(prior.funds[who])-BigInt(after.funds[who])===p&&after.sales.length===prior.sales.length+1,label+' accounting');
  for(const [j,to] of recipients.entries()){
   const legs=sale.legs.filter(x=>x.leg===j);
   check(BigInt(after.funds[to]??0)-BigInt(prior.funds[to]??0)===amounts[j]&&
    (amounts[j]===0n?legs.length===0:legs.length===1&&legs[0].address===to&&BigInt(legs[0].amount)===amounts[j]),label+' leg '+j);
  }
  pass(label,amounts[2]===0n||amounts[2]*25n===p);
  sales.push({scenario:label,totalMist:String(p),splitMist:amounts.map(String)});
 }
 const referred=[20000000000n,1250000000n,1000000000n,1375000000n,1375000000n];
 const direct=[20000000000n,1250000000n,0n,1875000000n,1875000000n];
 const linked=[33600000000n,2100000000n,1680000000n,2310000000n,2310000000n];
 let prior=snapshot();await execute(first);verify('Referred',0,A,referred,prior);
 await reject('Purchase replay','replay',()=>execute(first));
 await reject('Sold item repurchased','unavailable',()=>doIt(B,'buy',quote(0,null)));
 prior=snapshot();await doIt(B,'buy',quote(1,null));verify('Direct',1,B,direct,prior);
 prior=snapshot();await doIt(C,'buy',quote(2,R,price,2));verify('Linked and repriced',2,C,linked,prior);
 prior=snapshot();await doIt(A,'buy',quote(3));verify('Repeat referred purchase',3,A,referred,prior);
 const race=await Promise.all([seal(Z,'buy',quote(4)),seal(C,'buy',quote(4))]);
 prior=snapshot();
 const results=await Promise.allSettled(race.map(x=>execute(x)));
 const win=results.findIndex(x=>x.status==='fulfilled');
 pass('Exactly one winning purchase',win>=0&&results[1-win].reason?.message==='unavailable');
 verify('Concurrent linked buyers',4,race[win].address,referred,prior);
 pass('Losing buyer keeps balance',snapshot().funds[race[1-win].address]===prior.funds[race[1-win].address]);
 await doIt(O,'pause');
 pass('Owner can also pause',snapshot().halted);
 return {passes,blocked,sales,splitOrder:['treasury','fund','referrer','developer1','developer2'],
 simulatedReferralMist:snapshot().funds[R]==null?'0':String(BigInt(snapshot().funds[R])-200000000000n)};
}
