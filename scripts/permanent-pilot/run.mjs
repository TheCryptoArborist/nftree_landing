export {init,sign,approvalSign,personal} from '../two-wallet/model.mjs';
export {live} from '../two-wallet/run.mjs';
import {exercise} from './proofs.mjs';
import {approvals} from './approvals.mjs';
import {market,id,check} from '../two-wallet/model.mjs';
export async function run(accounts){
 const [owner,dev]=accounts.map(x=>x.address);
 const {rows,confirm,report}=await exercise(accounts.slice(2).map(a=>a.address));
 const {market:marketId,registry}=await approvals(accounts,rows,confirm);
 const time={now:Date.now()+35*86400000};
 const items=[id(),id()],price='25000000000';
 const {execute,snapshot}=market({owner,dev,identities:accounts,items,registry,marketId,time});
 const send=async(w,action,terms)=>execute(await window.fixtureSign(w,{domain:'NFTree simulated only',market:marketId,
  epoch:0,action,terms,nonce:id(),until:time.now+10000}));
 for(const w of [owner,dev])await send(w,'resume',{});
 for(const [i,row] of rows.entries()){
  const t={id:items[i],price,revision:1,evidence:i+1,returnTo:owner};
  for(const w of [owner,dev])await send(w,'list',t);
  await send(owner,'deposit',t);
  await send(row.buyer,'buy',{id:t.id,payment:price,revision:1,expectedRef:row.recipient});
 }
 const sales=snapshot().sales;
 check(sales.length===2&&sales.every(s=>s.legs.some(x=>x.leg===2&&x.address===rows[0].recipient&&x.amount==='1000000000')),'commission');
 return {...report,operatorCalls:4,recipientChangesBlocked:2,simulatedDaysAfterApproval:35,purchases:sales.length,referralMistPerSale:'1000000000'};
}
