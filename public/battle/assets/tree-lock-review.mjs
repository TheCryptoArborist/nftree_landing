import {minimum,preview,confirm} from './tree-lock-actions.mjs';

const waiting=new Map();
function remember(wallet,entry){
 if(entry)waiting.set(wallet,entry);else waiting.delete(wallet);
 try{
  const key='garden.tree.pending.'+wallet;
  if(entry)sessionStorage.setItem(key,JSON.stringify(entry,(_,v)=>typeof v==='bigint'?String(v):v));
  else sessionStorage.removeItem(key);
 }catch{}
}
function pending(wallet){
 if(waiting.has(wallet))return waiting.get(wallet);
 try{
  const saved=JSON.parse(sessionStorage.getItem('garden.tree.pending.'+wallet));
  if(saved?.item)saved.item.amount=BigInt(saved.item.amount);
  if(saved?.digest)return saved;
 }catch{}
 return null;
}
export function createReview({React,useWallet,submit,treeAmount}){
 const h=React.createElement;
 return function Review({account,wallet,status,now,opened,power,refresh}){
  const {currentWallet:provider,connectionStatus}=useWallet();
  const [review,setReview]=React.useState(null),[busy,setBusy]=React.useState(false);
  const [message,say]=React.useState(''),[sent,setSent]=React.useState(()=>pending(wallet));
  const [ack,accept]=React.useState(false),alive=React.useRef(null),working=React.useRef(false);
  React.useLayoutEffect(()=>{
   const instance={provider,account,opened};
   alive.current=instance;
   setReview(null);accept(false);setSent(pending(wallet));
   return ()=>{alive.current=null};
  },[provider,account,opened,wallet]);
  const current=()=>opened&&provider&&connectionStatus==='connected'&&account.address.toLowerCase()===wallet&&
    provider.accounts.some(a=>a.address.toLowerCase()===wallet&&a.chains?.includes('sui:mainnet'));
  const heading=React.useRef(null);
  React.useEffect(()=>{if(review)heading.current?.focus()},[review]);
  function cancel(){setReview(null);accept(false)}
  async function prepare(item){
   if(working.current||pending(wallet))return;
   const instance=alive.current;
   if(!current()){say('Connect this wallet on Sui mainnet.');return}
   working.current=true;setBusy(true);say('Checking the transaction on Sui…');cancel();
   try{
    const result=await preview(wallet,item);
    if(instance!==alive.current||!current()){say('Wallet or panel changed. Start a new review.');return}
    setReview({...result,instance});say('');
   }catch(e){
    say((/^(Cannot verify TREE|You need 1,000,000|The Sui clock)/.test(e.message)?e.message:
     'Could not verify this transaction. Check your TREE and SUI balances and refresh.')+' No wallet request was sent.');
   }finally{working.current=false;setBusy(false)}
  }
  async function check(entry,tries){
   for(let i=0;i<tries;i++){
    if(i)await new Promise(done=>setTimeout(done,1800));
    const result=await confirm(wallet,entry.item,entry.digest).catch(()=>null);
    if(!result)continue;
    remember(wallet,null);setSent(null);
    if(result.failed){say('Transaction failed on Sui. Check wallet history for gas charges.');return}
    say(entry.item?treeAmount(entry.item.amount)+' TREE returned to your wallet.':
     '1,000,000 TREE locked until '+new Date(Number(result.unlock_at_ms)).toLocaleString()+'.');
    refresh();
    return;
   }
   say('Result unconfirmed. Check wallet activity before doing anything else. Checking status never submits a transaction.');
  }
  async function approve(){
   if(!review||!ack||working.current||pending(wallet))return;
   const {instance,transaction,item,digest,until}=review;
   cancel();
   const valid=status&&(!item||status.locks.some(r=>r.id===item.id&&r.amount===item.amount&&r.at===item.at&&r.at<=now));
   if(!valid||!current()||instance!==alive.current||performance.now()>=until){
    say('Review expired or details changed. Please review again.');return
   }
   working.current=true;setBusy(true);say('Review the request in your wallet.');
   const entry={digest,item};
   remember(wallet,entry);
   try{
    const result=await submit(provider,{account,chain:'sui:mainnet',transaction});
    if(result?.digest!==digest)throw Error('Unexpected transaction digest');
    setSent(entry);say('Checking the receipt on Sui…');
    await check(entry,4);
   }catch(e){
    if(e?.code===4001||/user (rejected|denied|cancelled|canceled)|rejected by (the )?user/i.test(e?.message||'')){
     remember(wallet,null);setSent(null);say('Wallet request declined.');
    }else{
     setSent(entry);say('Wallet result uncertain. Check wallet activity and the transaction status before retrying.');
    }
   }finally{working.current=false;setBusy(false)}
  }
  const button=(label,fn,disabled=false,kind='')=>h('button',{type:'button',className:'glt-action '+kind,disabled:busy||disabled,onClick:fn},label);
  const item=review?.item;
  const value=treeAmount(item?.amount??minimum)+' TREE';
  const canReview=status&&opened&&!sent&&!busy&&!review;
  return h('section',{className:'glt-review','aria-label':'Manage TREE'},
   message&&h('p',{role:'status'},message),
   sent&&h(React.Fragment,null,h('small',null,'Expected transaction'),h('code',null,sent.digest),
     button('Check status',async()=>{setBusy(true);try{await check(sent,1)}finally{setBusy(false)}})),
   canReview&&h(React.Fragment,null,
    status.locks.filter(r=>r.at<=now).map(r=>h('div',{key:r.id},button('Review unlock · '+treeAmount(r.amount)+' TREE · …'+r.id.slice(-6),()=>prepare(r)))),
    button(status.locks.length?'Review another 30-day lock':'Review 30-day lock · 1,000,000 TREE',()=>prepare(null),false,status.locks.length?'secondary':'')),
   review&&h(React.Fragment,null,
    h('h3',{ref:heading,tabIndex:-1},(item?'Unlock ':'Lock ')+value),
    h('small',null,item?'Return to this wallet':'Receipt owner'),h('code',null,wallet),
    item&&h(React.Fragment,null,h('small',null,'Mature receipt'),h('code',null,item.id)),
    h('p',null,item?'The full amount returns to this wallet. Unlocking may remove TREE Power for future battles.':
     'Locked for 30 days from confirmation. Estimated unlock '+new Date(Number(review.proof.unlock_at_ms)).toLocaleString()+'. No early withdrawal, yield or automatic return.'),
    !item&&(power==='Qualified'||status?.locks?.length>0)&&h('p',null,'You already qualify or have a lock. Another lock gives no extra card.'),
    h('p',null,'Sui mainnet · Network gas in SUI applies. No project fee.'),
    h('label',null,h('input',{type:'checkbox',checked:ack,onChange:e=>accept(e.target.checked)}),
      item?'I want to reclaim this receipt.':'I understand these tokens will be unavailable for 30 days.'),
    button('Continue to wallet',approve,!ack||!status),
    button('Cancel review',()=>{cancel();say('')},false,'secondary')));
 };
}
