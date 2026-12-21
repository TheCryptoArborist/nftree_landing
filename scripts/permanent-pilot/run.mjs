export {init,sign,approvalSign,personal} from '../two-wallet/model.mjs';
export {live} from '../two-wallet/run.mjs';
import {exercise} from './proofs.mjs';
import {approvals} from './approvals.mjs';
import {market,id,check} from '../two-wallet/model.mjs';
export async function run(accounts){
 const [owner,outsider]=accounts.map(x=>x.address);
 const {rows,confirm,report}=await exercise(accounts.slice(2).map(a=>a.address));
 const {market:marketId,registry}=await approvals(accounts,rows,confirm);
 const time={now:Date.now()+35*86400000};
 const items=[id(),id()],price='25000000000';
 const {execute,snapshot}=market({owner,singleAdmin:true,identities:accounts,items,registry,marketId,time});
 const send=async(w,action,terms)=>execute(await window.fixtureSign(w,{domain:'NFTree simulated only',market:marketId,
  epoch:0,action,terms,nonce:id(),until:time.now+10000}));
 const denied=[];
 for(const action of ['resume','pause','list','reprice','deposit','cancel']){
  try {await send(outsider,action,{})}
  catch(e){if(!['operator','owner only'].includes(e.message))throw e;denied.push(action);continue}
  throw Error('unexpected access '+action);
 }
 await send(owner,'resume',{});
 for(const [i,row] of rows.entries()){
  const t={id:items[i],price,revision:1,evidence:i+1,returnTo:owner};
  await send(owner,'list',t);
  await send(owner,'deposit',t);
  await send(row.buyer,'buy',{id:t.id,payment:price,revision:1,expectedRef:row.recipient});
 }
 const sales=snapshot().sales;
 check(sales.length===2&&sales.every(s=>s.legs.some(x=>x.leg===2&&x.address===rows[0].recipient&&x.amount==='1000000000')),'commission');
 return {...report,adminCount:1,denied,referralSignatures:2,recipientChangesBlocked:2,simulatedDaysAfterApproval:35,purchases:sales.length,referralMistPerSale:'1000000000'};
}
