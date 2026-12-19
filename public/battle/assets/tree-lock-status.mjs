import {createReview} from './tree-lock-review.mjs';
// Receipts stay in custody after maturity until the owner reclaims them.
const addressPattern=/^0x[0-9a-f]{64}$/i;
const raw=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
export function receiptStatus(data,wallet,now){
 if(!addressPattern.test(wallet)||data?.wallet?.toLowerCase()!==wallet.toLowerCase()||!Array.isArray(data.sources))return null;
 const source=data.sources.find(s=>s.source==='tree-lock');
 const list=source?.evidence?.locks;
 if(!Array.isArray(list)||!raw(source.underlyingTreeRaw)||list.length!==source.evidence.positionCount)return null;
 if(source.status!==(list.length?'qualified-data':'verified-zero'))return null;
 const ids=new Set(),locks=[];
 let held=0n,ready=0n;
 for(const item of list){
  if(!item||!addressPattern.test(item.objectId)||!raw(item.amountRaw)||!raw(item.unlockAtMs))return null;
  const id=item.objectId.toLowerCase(),at=Number(item.unlockAtMs),amount=BigInt(item.amountRaw);
  if(ids.has(id)||amount<1000000000000n||at<1e12||at>8640000000000000)return null;
  ids.add(id);
  if(at<=now)ready+=amount;else held+=amount;
  locks.push({id,amount,at});
 }
 if(ready+held!==BigInt(source.underlyingTreeRaw))return null;
 locks.sort((a,b)=>a.at-b.at);
 return {held,ready,locks,next:locks.find(x=>x.at>now)?.at};
}
export function treeAmount(raw){
 const fraction=String(raw%1000000n).padStart(6,'0').replace(/0+$/,'');
 return (raw/1000000n).toLocaleString('en-US')+(fraction?'.'+fraction:'');
}
export function remaining(at,now){
 const min=Math.ceil((at-now)/60000);
 if(min<=0)return 'Ready to reclaim';
 if(min>=1440)return Math.floor(min/1440)+'d '+Math.floor(min%1440/60)+'h left';
 return (min>=60?Math.floor(min/60)+'h ':'')+min%60+'m left';
}
export function createLockPanel({React,useWallet,useCache,submit,useQuery,eligibility,useBalance}){
 const {createElement:h,useRef,useState,useEffect}=React;
 const Review=createReview({React,useWallet,submit,treeAmount});
 function Balance({wallet}){
  const b=useBalance(wallet);
  return h('strong',null,b.status==='ready'?b.exactLabel:b.status==='loading'?'Checking…':'Unavailable');
 }
 function Details({wallet,openRef,account}){
  const dialog=useRef(null),[opened,setOpen]=useState(false),[now,tick]=useState(Date.now);
  const cache=useCache();
  const [refreshing,setRefreshing]=useState(false);
  async function refresh(){
   setRefreshing(true);
   cache.invalidateQueries({queryKey:['tree-balance',wallet]});
   tick(Date.now());
   try{
    const next=await eligibility(wallet+'?refresh=1');
    if(next.wallet?.toLowerCase()!==wallet)throw Error();
    cache.setQueryData(['fifth-move-eligibility',wallet],next);
   }catch{await q.refetch()}finally{setRefreshing(false)}
  }
  const q=useQuery({queryKey:['fifth-move-eligibility',wallet],queryFn:()=>eligibility(wallet),staleTime:60000,
   refetchInterval:opened?60000:false,refetchOnWindowFocus:true});
  const data=q.isError?null:q.data, status=receiptStatus(data,wallet,now);
  useEffect(()=>{
   if(!status?.next)return;
   const t=setTimeout(()=>tick(Date.now()),Math.max(100,Math.min(60000,status.next-Date.now()+10)));
   return ()=>clearTimeout(t);
  },[now,status?.next]);
  const power=data?.wallet?.toLowerCase()!==wallet?'':data.status==='qualified'?'Qualified':data.status==='not-qualified'?'Not qualified':'Unverified';
  const label=!status?(q.isFetching?'Checking…':'Unavailable'):status.ready?'Ready to reclaim':
    status.next?remaining(status.next,now):power==='Qualified'?'Power qualified':'No lock';
  const row=(name,value)=>h('div',{className:'glt-row'},h('span',null,name),value);
  const amount=v=>h('strong',null,treeAmount(v)+' TREE');
  const open=()=>{tick(Date.now());setOpen(true);dialog.current.showModal();if(!q.isFetching)q.refetch()};
  useEffect(()=>{if(!openRef)return;openRef.current=open;return ()=>{openRef.current=null}});
  return h(React.Fragment,null,
   !openRef&&h('button',{type:'button',className:'glt-trigger','aria-haspopup':'dialog',
     onClick:open},
    'TREE',h('span',null,' · '+label),' ›'),
   h('dialog',{className:'gs-guide glt-panel',ref:dialog,'aria-label':'TREE lock status',onClose:()=>setOpen(false)},
    h('button',{type:'button',className:'gs-close',onClick:()=>dialog.current.close()},'Close'),
    h('small',null,wallet.slice(0,8)+'…'+wallet.slice(-6)),
    h('h2',null,'Your TREE'),
    row('Liquid balance',opened?h(Balance,{wallet}):null),
    row('TREE Power',h('strong',null,power||(q.isFetching?'Checking…':'Unavailable'))),
    status?h(React.Fragment,null,
     row('Still locked',amount(status.held)),row('Ready to reclaim',amount(status.ready)),
     !status.locks.length&&h('p',null,'No Garden Battles TREE lock in this wallet.'),
     status.locks.map(item=>h('div',{className:'glt-lock',key:item.id},
      row(treeAmount(item.amount)+' TREE',h('b',null,remaining(item.at,now))),
      h('time',{dateTime:new Date(item.at).toISOString()},item.at>now?'Unlocks ':'Matured ',
        new Date(item.at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'}))))):
     h('p',{role:'status'},q.isFetching?'Checking lock receipts…':'Could not verify your locks. Refresh to try again.'),
    h(Review,{account,wallet,status,now,opened,power,refresh}),
    h('p',null,'A Garden Battles lock holds at least 1,000,000 TREE for 30 days. Tokens stay locked until you reclaim them.'),
    h('p',null,'Supported SuiDex liquidity also counts toward TREE Power. A liquid balance alone does not qualify.'),
    h('button',{className:'gs-text',type:'button',disabled:q.isFetching||refreshing,onClick:refresh},q.isFetching||refreshing?'Checking…':'Refresh lock status')
   ));
 }
 return function LockPanel({account,openRef}){
  const wallet=account?.address?.toLowerCase();
  return addressPattern.test(wallet)?h(Details,{wallet,openRef,account,key:wallet}):null;
 }
}
