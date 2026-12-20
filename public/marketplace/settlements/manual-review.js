import {validWallet} from '../protocol.js';
const node=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const short=s=>s.slice(0,7)+'…'+s.slice(-6);
const labels={conflict:'Settlement mismatch',overdue:'Missing over 24h',missing:'Missing receipt'};
const actions={hold:'Keep on hold',retry:'Request another verification',escalate:'Escalate discrepancy',reject:'Recommend rejection'};
const reasons=['Evidence incomplete','Purchase not found','Conflicting records','Outside consent window','Wallet or binding mismatch','Duplicate or prior payment','Evidence ready for recheck'];
const checks=['Match the digest, pool, buyer and permanent referral binding to the signed review.',
 'Confirm success within the signed window and after launch using trusted Sui records.',
 'Verify original NFT delivery and the exact 25 SUI Tree Fund coin.',
 'Check for an existing receipt, commission or treasury payment before any retry.'];
const displayTime=s=>new Date(s).toLocaleString();
function select(label,choices){
 const el=document.createElement('select');el.setAttribute('aria-label',label);
 for(const [value,name] of Object.entries(choices))el.add(new Option(name,value));
 return el;
}
export function reviewCases({records,unresolved,asOf,payments,network}){
 if(payments!==false||network!=='sui:mainnet'||!Array.isArray(unresolved)||!Number.isFinite(Date.parse(asOf)))throw Error('Invalid snapshot');
 const seen=new Set(records.map(r=>r.digest));
 const cases=records.filter(r=>r.recipient&&r.status==='hold').map(r=>({
  kind:'conflict',issue:r.issue,accepted:r.accepted,expires:r.expires,digest:r.digest,buyer:r.buyer,recipient:r.recipient,pool:r.pool,
  serial:r.serial,item:r.item,coin:r.coin,payment:r.payment,time:r.time
 }));
 for(const r of unresolved){
  if(seen.has(r.digest)||!(Date.parse(r.accepted)<Date.parse(r.expires)))throw Error('Conflicting review');
  seen.add(r.digest);
  cases.push({kind:Date.parse(asOf)-Date.parse(r.expires)>=86400000?'overdue':'missing',
   digest:r.digest,buyer:r.buyer,recipient:r.recipient,pool:r.pool,accepted:r.accepted,expires:r.expires});
 }
 for(const c of cases)if(![c.buyer,c.recipient,c.pool].every(validWallet)||c.buyer===c.recipient||
  !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(c.digest))throw Error('Invalid case');
 return cases;
}
export function manualReview(snapshot){
 const cases=reviewCases(snapshot);
 const panel=node('details','');panel.id='manualReview';panel.className='sheet';
 const heading=node('summary','Referral review · '+cases.length+' '+(cases.length===1?'case':'cases'));
 panel.append(heading);
 if(!cases.length){panel.append(node('p','No missing referral receipts or settlement mismatches in this snapshot.'));return panel}
 panel.append(node('p','Signed checkouts can be abandoned. A missing receipt does not establish a sale. Mismatches also appear under On hold. These cases add nothing to earnings.'));
 const tools=node('div','');tools.className='controls';
 const search=document.createElement('input');search.type='search';search.placeholder='Find digest, wallet or #serial';
 search.setAttribute('aria-label','Search referral cases');
 const filter=select('Case type',{'':'All cases',...labels});
 const picker=select('Select case',{});
 const detail=node('div','');
 tools.append(search,filter);panel.append(tools,picker,detail);
 function show(){
  detail.replaceChildren();
  const c=cases.find(x=>x.digest===picker.value);
  if(!c){detail.append(node('p','No matching cases.'));return}
  const conflict=c.kind==='conflict';
  detail.append(node('h3',labels[c.kind]),node('p',conflict?
   'Compare the settlement and commission records. Do not send a replacement payment.':
   'Look up the original transaction. If the result is unclear, keep it on hold. Never ask the buyer to purchase again.'));
  const fields=[['Purchase digest',c.digest],['Buyer',c.buyer],['Referrer',c.recipient],['Pool',c.pool]];
  if(conflict&&c.issue)fields.unshift(['Discrepancy',c.issue]);
  if(conflict)fields.push(['NFTree #'+c.serial,c.item],['Tree Fund coin',c.coin],['Payment digest',c.payment||'Unavailable'],['Sale',displayTime(c.time)]);
  if(c.accepted&&c.expires)fields.push(['Consent accepted',displayTime(c.accepted)],['Consent expired',displayTime(c.expires)]);
  const grid=node('div','');grid.className='caseFields';
  for(const [label,value] of fields){
   const field=node('div','');field.append(node('b',label),node('code',value));grid.append(field);
  }
  detail.append(grid,node('h3','Evidence checklist'));
  const boxes=checks.map(t=>{
   const label=node('label',''),input=document.createElement('input');input.type='checkbox';
   label.append(input,node('span',t));detail.append(label);return input;
  });
  const row=node('div','');row.className='controls';
  const action=select('Recommendation',actions),reason=select('Reason',reasons);
  const save=node('button','Download case notes');save.type='button';
  row.append(action,reason,save);
  const notes=node('textarea','');
  notes.maxLength=600;notes.rows=2;
  notes.setAttribute('aria-label','Evidence references');
  notes.placeholder='Optional evidence references, such as a checkpoint number. Leave out keys and signatures.';
  detail.append(node('h3','Review notes'),notes,row,node('p','Private JSON file. Download before switching cases or locking. Nothing is saved online. Recommendations cannot release funds or change the ledger.'));
  save.onclick=()=>{
   if(!panel.isConnected||picker.value!==c.digest)return;
   const file={snapshot:snapshot.asOf,reviewedAt:new Date().toISOString(),reviewer:snapshot.wallet,
    network:snapshot.network,case:c,checked:checks.filter((_,i)=>boxes[i].checked),
    references:notes.value.trim(),recommendation:actions[action.value],reason:reasons[reason.selectedIndex],advisoryOnly:true,payments:false};
   const a=document.createElement('a');
   a.download='NFTree-review-'+c.digest+'.json';
   a.href=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:'application/json'}));
   a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
 }
 function refresh(){
  const q=search.value.trim().toLowerCase().replace(/^#/,'');
  const results=cases.filter(c=>(!filter.value||filter.value===c.kind)&&
   [c.digest,c.buyer,c.recipient,c.serial].some(s=>s&&s.toLowerCase().includes(q)));
  picker.replaceChildren();
  for(const c of results)picker.add(new Option([labels[c.kind],c.serial?'#'+c.serial:short(c.buyer),short(c.digest)].join(' · '),c.digest));
  picker.hidden=!results.length;show();
 }
 search.oninput=filter.onchange=refresh;picker.onchange=show;refresh();
 return panel;
}
