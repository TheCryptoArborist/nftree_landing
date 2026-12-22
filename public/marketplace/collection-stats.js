// Inert until explicitly mounted with a shared, normalized snapshot.
export function renderStats(host,data,{now=Date.now()}={}){
 const root=host.shadowRoot||host.attachShadow({mode:'open'});
 root.innerHTML=`<style>
 :host{display:block;margin:16px 0;color:#edf9fa;text-align:left;font:14px/1.4 system-ui,sans-serif;container-type:inline-size}
 section{border:1px solid #285055;border-radius:14px;padding:18px 20px;background:linear-gradient(115deg,#0d2d31,#08141f 72%)}
 header,h3,footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
 header,footer{justify-content:space-between}
 h3{margin:0;font-size:18px;letter-spacing:-.4px}
 svg{color:#61efd2}
 span,footer,dt,small{color:#b1c9ce;font-size:12px}
 b{color:#ffda81;background:#342c1d;border-radius:5px;padding:3px 7px;font-size:11px;letter-spacing:.04em}
 dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin:15px 0}
 dl div{border-left:2px solid #2d6967;padding-left:12px}
 dd{margin:2px 0 0;font-variant-numeric:tabular-nums;font-weight:700;font-size:21px;overflow-wrap:anywhere}
 small{display:block;font-weight:400}
 dl div:nth-child(-n+4) dd{color:#68f2d3}
 footer{border-top:1px solid #254046;padding-top:10px}
 details{font-size:13px;line-height:1.6;margin-bottom:12px}summary{cursor:pointer;color:#69e8d2}
 @container(max-width:650px){section{padding:14px}dl{grid-template-columns:repeat(2,minmax(0,1fr))}dd{font-size:17px}dl div{padding-left:7px}}
 </style><section aria-label="NFTree collection activity">
 <header><h3><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M4 20v-5m5 5V9m5 11V12m5 8V4"/></svg>Collection activity</h3><span role="status"></span></header>
 <dl></dl><footer>Source · Sui mainnet <small></small></footer></section>`;
 const grid=root.querySelector('dl'),status=root.querySelector('span');
 const age=now-data?.asOf;
 const dated=data?.datedOnly===true&&data.audit;
 if(!dated&&(!Number.isFinite(age)||age<0||age>3600000||!['sales','dailySales','mints','serials','marketSales','poolSales'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0)||
    !['volume','dailyVolume','marketVolume','poolVolume','marketCommission'].every(k=>typeof data[k]==='string'&&/^\d+$/.test(data[k])))){
  status.textContent='Statistics unavailable';grid.style.display='none';return;
 }
 status.textContent=dated?'Dated supply snapshot':(age>1800000?'Sales delayed · ':'Sales updated · ')+new Date(data.asOf).toISOString().slice(0,16).replace('T',' ')+' UTC';
 root.querySelector('footer small').textContent=dated?'Supply checkpoint '+data.audit.checkpoint:'Sales at checkpoint '+data.cp+' · Original pool and official marketplace only';
 const fmt=n=>n.toLocaleString('en-US');
 function sui(mist){
  const n=BigInt(mist),tail=String(n%1000000000n).padStart(9,'0').replace(/0+$/,'');
  return fmt(n/1000000000n)+(tail?'.'+tail:'')+' SUI';
 }
 function add(label,value,sub){
  const box=document.createElement('div'),title=document.createElement('dt'),amount=document.createElement('dd');
  title.textContent=label;amount.textContent=value;
  if(sub)amount.append(Object.assign(document.createElement('small'),{textContent:sub}));
  box.append(title,amount);grid.append(box);
 }
 const audit=data.audit;
 const stamp=at=>new Date(at).toISOString().slice(0,10)+' UTC';
 const ranked=data.holders!=null&&data.circulating!=null;
 add('Total supply',audit?fmt(audit.total):'—',audit?'Audit · '+stamp(audit.asOf):'Awaiting reconciliation');
 add('Circulating supply',ranked?fmt(data.circulating):'—',ranked?'Ownership · '+stamp(data.holdersAt):'Snapshot unavailable');
 add('Community wallets',ranked?fmt(data.holders):'—','Excludes 5 project wallets');
 add('Sales pool inventory',audit?fmt(audit.reserve):'—',audit?'Audit · '+stamp(audit.asOf):'Awaiting reconciliation');
 if(!dated){
 add('Total sales',fmt(data.sales),sui(data.volume));
 add('Last 24 hours',fmt(data.dailySales)+' sales',sui(data.dailyVolume));
 add('Original pool',fmt(data.poolSales)+' sales',sui(data.poolVolume));
 add('Official marketplace',fmt(data.marketSales)+' sales',sui(data.marketVolume));
 }
 const details=document.createElement('details');
 details.append(Object.assign(document.createElement('summary'),{textContent:dated?'How supply is counted':'Supply and referral details'}));
 const note=document.createElement('p');
 note.textContent=(audit?fmt(audit.mints)+' mint events − '+fmt(audit.deleted)+' deletions = '+fmt(audit.total)+' live NFTrees at checkpoint '+audit.checkpoint+'. ':'')+
  (ranked?'Circulation counts individually held NFTrees outside the administrator and four payout wallets at checkpoint '+data.holderCheckpoint+'. Pool inventory and wrapped listings are excluded. ':'')+
  (dated?'Sales statistics are unavailable.':'Settled pool referrals · '+(data.poolCommission==null?'unavailable':sui(data.poolCommission))+' · Marketplace referrals · '+sui(data.marketCommission));
 details.append(note);
 grid.after(details);
}
