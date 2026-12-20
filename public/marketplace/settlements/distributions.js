import {allocation,poolPrice} from '../allocation.js';
import {sui} from '../admin/model.js?v=6';

export function summarize(records){
 const names={treasury:'Tree Treasury',donation:'Tree Fund reserve',project:'Project dev fee',referral:'Referral · 4%'};
 const amounts=Object.keys(names).map(key=>({key,name:names[key],pending:0n,paid:0n}));
 for(const r of records){
  if(r.status==='hold')continue;
  if(!['pending','paid'].includes(r.status))throw Error();
  const split=allocation(poolPrice,r.recipient!==null);
  for(const a of amounts)a[r.status]+=BigInt(split[a.key]);
 }
 return amounts;
}

export function report(records){
 const section=document.createElement('section');
 section.className='sheet distributions';
 const title=document.createElement('h2');
 title.textContent='Pool distributions';
 const caption=document.createElement('p');
 caption.textContent='All receipts in SUI. Pending amounts are estimates. Held receipts are excluded.';
 const table=document.createElement('table');
 const header=table.createTHead().insertRow();
 for(const value of ['Destination','Pending','Paid']){
  const cell=document.createElement('th');cell.scope='col';cell.textContent=value;header.append(cell);
 }
 const body=table.createTBody();
 for(const a of summarize(records)){
  const row=body.insertRow();
  for(const value of [a.name,sui(a.pending),sui(a.paid)])row.insertCell().textContent=value;
 }
 section.append(title,caption,table);
 return section;
}
