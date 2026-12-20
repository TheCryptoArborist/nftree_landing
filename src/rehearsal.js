import {getWallets} from '@mysten/wallet-standard';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';

const roles = new Map([
  ['https://nftree.net',['Buyer','0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6']],
  ['https://admin.nftree.net',['Referrer','0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4']]
]);
const role=roles.get(location.origin);
if(role && window.top===window && ['/marketplace/rehearsal','/marketplace/rehearsal.html'].includes(location.pathname) && !location.search && !location.hash) start(...role);

function start(label,address){
  const el=id=>document.getElementById(id);
  const suffix=address.slice(-4).toUpperCase();
  const registry=getWallets();
  const status=text=>el('status').textContent=text;
  const find=accounts=>accounts?.find(a=>a.address===address && a.chains?.includes('sui:mainnet'));
  el('role').textContent=label+' · '+suffix;
  el('address').textContent=address;
  let epoch=0,timer,stop;
  function clear(text){
    ++epoch;
    clearTimeout(timer);
    stop?.();
    stop=null;
    el('verify').onclick=null;
    el('message').textContent='';
    el('preview').hidden=el('verify').hidden=el('lock').hidden=true;
    el('connect').hidden=el('connect').disabled=false;
    status(text);
  }
  el('lock').onclick=()=>clear('Check cleared.');
  window.addEventListener('pagehide',el('lock').onclick);
  registry.on('unregister',()=>clear('Wallet list changed. Connect again.'));
  el('connect').onclick=async()=>{
    if(el('connect').disabled)return;
    const wallets=registry.get().filter(w=>/^Slush\b/i.test(w.name) &&
      w.features['standard:connect']?.connect && w.features['standard:events']?.on &&
      w.features['sui:signPersonalMessage']?.signPersonalMessage);
    if(wallets.length!==1)return clear('Enable one Slush wallet and try again.');
    const [w]=wallets;
    const ticket=++epoch;
    el('connect').disabled=true;
    el('lock').hidden=false;
    status('Share only '+suffix+' with '+location.hostname+'.');
    timer=setTimeout(()=>clear('Connection expired.'),120000);
    try{
      let latest,account;
      stop=w.features['standard:events'].on('change',event=>{
        if(ticket!==epoch || !Array.isArray(event.accounts))return;
        latest=event.accounts;
        if(account&&!find(latest))clear('Account changed. Connect again.');
      });
      const result=find(w.accounts)?null:await w.features['standard:connect'].connect({silent:false});
      if(ticket!==epoch)return;
      account=find(latest??result?.accounts??w.accounts);
      if(!account)return clear('Slush did not share '+suffix+' on Sui mainnet. Check this site’s permissions.');
      clearTimeout(timer);
      const until=Date.now()+120000;
      const text=['NFTree wallet rehearsal only',location.origin,label+' '+address,
        'No referral binding, purchase, payment or login.',
        'Expires '+new Date(until).toISOString(),crypto.randomUUID()].join('\n');
      const message=new TextEncoder().encode(text);
      el('message').textContent=text;
      el('connect').hidden=true;
      el('preview').hidden=el('verify').hidden=el('verify').disabled=false;
      status('Compare this message with Slush. It expires in two minutes.');
      timer=setTimeout(()=>clear('Message expired. Connect again.'),120000);
      el('verify').onclick=async()=>{
        if(ticket!==epoch||el('verify').disabled)return;
        if(Date.now()>=until)return clear('Message expired.');
        el('verify').disabled=true;
        status('Waiting for Slush…');
        try{
          const {signature}=await w.features['sui:signPersonalMessage'].signPersonalMessage({account,message:message.slice()});
          if(ticket!==epoch)return;
          const valid=await isValidPersonalMessageSignature(message,signature,{address});
          if(ticket!==epoch)return;
          if(!valid||Date.now()>=until)throw Error();
          clearTimeout(timer);
          el('verify').hidden=el('preview').hidden=true;
          el('verify').onclick=null;
          el('message').textContent='';
          status(label+' '+suffix+' verified in this tab. Result clears in five minutes.');
          timer=setTimeout(()=>clear('Result expired.'),300000);
        }catch{if(ticket===epoch)clear('Cancelled, expired or unable to verify locally. No action taken.')}
      };
    }catch{if(ticket===epoch)clear('Connection cancelled or unavailable.')}
  };
  clear('Connect '+suffix+' to preview the message.');
}
