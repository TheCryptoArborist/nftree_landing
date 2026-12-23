import {market,listing,id} from '../public/marketplace/paused-listing.js';
import {allocation,destinations} from '../public/marketplace/allocation.js';

// Accept only normalized effects from a trusted finality reader, never client receipts.
export async function reconcile(order,digest,readFinal,recordOnce){
 const receipt=await readFinal(digest);
 const fail=()=>{throw Error('Pending verification')};
 if(order.market!==market||order.listing!==listing||order.original!==id||
    order.revision!=='1'||order.price!=='25000000000'||order.recipient===order.buyer||
    !receipt||receipt.source!=='official'||receipt.digest!==digest||receipt.finalized!==true||receipt.success!==true||
    receipt.deliveredTo!==order.buyer||receipt.deliveredId!==order.original||
    receipt.paid!==order.price||!Array.isArray(receipt.payouts))fail();
 for(const field of ['market','listing','original','buyer','revision','price','recipient']){
  if(receipt.sale?.[field]!==order[field])fail();
 }
 const [treasury,fund,dev1,dev2]=destinations;
 const split=allocation(order.price,order.recipient!==null);
 const legs=[[0,treasury,split.treasury],[1,fund,split.donation],[3,dev1,split.developer],[4,dev2,split.developer]];
 if(order.recipient)legs.push([2,order.recipient,split.referral]);
 if(receipt.payouts.length!==legs.length)fail();
 for(const [leg,recipient,amount] of legs){
  if(!receipt.payouts.some(p=>p.listing===order.listing&&p.leg===leg&&p.recipient===recipient&&p.amount===amount))fail();
 }
 return recordOnce(order.listing,digest,receipt.sale);
}
