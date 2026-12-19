const base='https://nftree.net/battle/pvp';
const valid=id=>typeof id==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id);
const delay=30000;
const optKey='nftree.battle.wallet-choice';
const names=['Slush','Nightly','Phantom','Other'];
export function invitation(search){
 const values=new URLSearchParams(search).getAll('invite');
 return values.length===0?null:values.length===1&&valid(values[0])?values[0]:'invalid';
}
export function destination(id){
 return id===null?base:base+'?invite='+(valid(id)?id:'invalid');
}
export function walletLinks(id,nightly,phantom){
 const url=destination(id);
 return {Nightly:nightly(url),Phantom:phantom(url)};
}
export function parseQueue(data,queueId){
 const f=data?.content?.fields;
 if(!queueId||data?.objectId!==queueId||!valid(data.previousTransaction)||Number(f?.target_growth)!==50||
    !Object.hasOwn(f,'waiting'))throw Error('Queue unavailable');
 const wait=f.waiting;
 const list=wait?.fields?.vec??wait?.vec??wait?.fields?.value?.fields?.vec??wait?.value?.fields?.vec??wait?.value?.vec??wait;
 if(Array.isArray(list)&&list.length>1)throw Error('Unexpected queue');
 const slot=Array.isArray(list)?list[0]:list;
 const entry=slot?.fields??slot;
 const empty=wait===null||Array.isArray(list)&&!list.length;
 if(!empty&&(!/^0x[0-9a-f]{1,64}$/i.test(entry?.player)||String(entry?.entry_fee_snapshot)!=='3000000000'))
   throw Error('Check match terms');
 return {id:data.previousTransaction,player:empty?null:entry.player.toLowerCase()};
}
export function state(q,id,address){
 if(!q)return 'unknown';
 if(id!==null&&(!q.player||id!==q.id))return 'expired';
 if(!q.player)return 'open';
 return q.player===address?.toLowerCase()?'mine':'waiting';
}
export function canJoin(before,now,id,address){
 return !!address&&!!before&&!!now&&before.id===now.id&&before.player===now.player&&
  ['open','waiting'].includes(state(now,id,address));
}
export function shareLinks(id){
 if(!valid(id))throw Error('Missing challenge');
 const url=destination(id),text='⚔️ Garden Battles • Challenger waiting! First to 50 Growth. NFTree required. 3 SUI entry + gas, 5 SUI to the winner. Check availability on NFTree.net.';
 const link=(site,args)=>site+'?'+new URLSearchParams(args);
 return {text,url,links:[
  ['Post on X',link('https://twitter.com/intent/tweet',{text,url})],
  ['Telegram',link('https://t.me/share/url',{url,text})],
  ['Facebook',link('https://www.facebook.com/sharer/sharer.php',{u:url})],
  ['Messages','sms:?body='+encodeURIComponent(text+' '+url)]
 ]};
}
async function imageCard(){
 const c=document.createElement('canvas');c.width=1200;c.height=630;
 const g=c.getContext('2d'),bg=g.createLinearGradient(0,0,1200,630);
 bg.addColorStop(0,'#041820'); bg.addColorStop(1,'#11463a');
 g.fillStyle=bg;g.fillRect(0,0,1200,630);
 g.strokeStyle='#53ebbc36';g.lineWidth=2;
 for(let r=90;r<610;r+=29){g.beginPath();g.arc(1000,312,r,0,7);g.stroke()}
 const line=(s,y,size,color)=>{g.fillStyle=color;g.font='bold '+size+'px system-ui';g.fillText(s,64,y,805)};
 line('NFTREE.NET    /    GARDEN BATTLES',94,30,'#71f7ce');
 line('Challenger waiting',221,77,'#ffe19a');
 line('First to 50 Growth',298,48,'white');
 line('3 SUI entry   •   5 SUI to the winner',405,38,'#83fbd6');
 line('NFTree required. Gas is separate.',459,28,'white');
 line('Check availability at NFTree.net/battle/pvp',558,30,'#ffe19a');
 const img=new Image();img.src='/battle/assets/battle-trees/player-stage-3.png';
 try{await img.decode();const k=Math.min(340/img.width,470/img.height);g.drawImage(img,995-img.width*k/2,315-img.height*k/2,img.width*k,img.height*k)}catch{}
 return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(new File([b],'Garden-Battles.png',{type:'image/png'})):reject(Error('Image unavailable'))));
}
export function createLobby({React,read,queue,Wallet,useBattle,nightly,phantom}){
 const {createElement:h,useState,useRef,useEffect}=React;
 const btn=(label,onClick,disabled=false,cls='')=>h('button',{type:'button',onClick,disabled,className:cls},label);
 async function inspect(){
  const q=queue(50);
  if(!q.queueId||q.queueType!=='v3')throw Error('Quick Match unavailable');
  let t;
  try{
   const data=await Promise.race([read(q.queueId),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('Read timeout')),9000)})]);
   return parseQueue(data,q.queueId);
  } finally {clearTimeout(t)}
 }
 function useLive(){
  const [snap,set]=useState({}),ref=useRef(0);
  async function update(){
   const ticket=++ref.current;
   try{const q=await inspect();if(ticket===ref.current)set({q,at:Date.now()});return q}
   catch{if(ticket===ref.current)set({error:true});return null}
  }
  useEffect(()=>{
   function refresh(){if(document.hidden){ref.current++;set({})}else update()}
   refresh(); const timer=setInterval(refresh,delay);
   document.addEventListener('visibilitychange',refresh);
   return ()=>{ref.current++;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
  },[]);
  return {...snap,update};
 }
 function Badge(){
  const {q,error}=useLive(),{address}=useBattle();
  const status=state(q,null,address);
  return h('span',{className:'gp-badge gp-'+status,'aria-live':'polite'},
   error?'Queue status unavailable':q?({mine:'You are queued',waiting:'● Challenger waiting',open:'Queue open'})[status]:'Checking queue…');
 }
 function WalletChoices({id}){
  const [pref,set]=useState(()=>{try{return localStorage.getItem(optKey)}catch{return null}});
  const [message,tell]=useState('');
  const url=destination(id);
  const options=walletLinks(id,nightly,phantom);
  function choose(e){
   const name=e.target.value;
   try{if(name)localStorage.setItem(optKey,name);else localStorage.removeItem(optKey);set(name)}
   catch{tell('This browser cannot save preferences.')}
  }
  return h('div',{className:'gp-wallet'},
   h('div',{className:'gp-wallet-list'},...names.slice().sort((a,b)=>Number(b===pref)-Number(a===pref)).map(name=>
    h('div',{key:name},options[name]?h('a',{href:options[name]},'Open '+name):
     h(Wallet,{walletFilter:name==='Slush'?w=>/slush/i.test(w.name):undefined,connectText:name==='Slush'?'Connect Slush':'All wallets'})))),
   h('label',null,'Preferred wallet on this device ',h('select',{value:pref||'',onChange:choose},
    h('option',{value:''},'Ask each time'),...names.map(n=>h('option',{key:n,value:n},n)))),
   h('p',null,'Already in a wallet browser? Choose All wallets. If the app won’t open, copy the link into its browser.'),
   btn('Copy PvP link',async()=>{try{await navigator.clipboard.writeText(url);tell('Link copied.')}catch{tell(url)}}),
   h('span',{role:'status'},message));
 }
 function Sharing({q,address,update}){
  const dialog=useRef(null),[message,tell]=useState(''),[file,save]=useState(null);
  const {url,text,links}=shareLinks(q.id);
  async function open(){
   const live=await update();
   if(live?.id!==q.id||state(live,null,address)!=='mine'||!dialog.current)return;
   tell('');dialog.current.showModal();
   imageCard().then(save).catch(()=>tell('Artwork unavailable. You can still share the link.'));
  }
  async function copy(){try{await navigator.clipboard.writeText(url);tell('Invitation link copied.')}catch{tell('Select and copy the link above.')}}
  async function native(){
   try{const args={title:'Garden Battles',text,url};
    if(file&&navigator.canShare?.({files:[file]}))args.files=[file];
    await navigator.share(args);
   }catch(e){if(e.name!=='AbortError')tell('Try Copy link or download the card.')}
  }
  function download(){
   const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return h('div',{className:'gp-sharing'},btn('Share challenge ↗',open,false,'gp-primary'),
   h('dialog',{ref:dialog,'aria-label':'Share PvP challenge'},
    btn('Close',()=>dialog.current.close(),false,'gp-close'),h('small',null,'GARDEN BATTLES'),
    h('h2',null,'Invite an opponent'),h('p',null,text),
    h('input',{readOnly:true,value:url,'aria-label':'Invitation link',onFocus:e=>e.target.select()}),
    h('div',{className:'gp-buttons'},navigator.share&&btn('Share to apps',native,false,'gp-primary'),btn('Copy link',copy),
      ...links.map(([title,href])=>h('a',{key:title,href,target:href.startsWith('sms:')?undefined:'_blank',rel:'noopener noreferrer'},title)),
      btn('Download card',download,!file)),
    h('p',null,'Anyone with the link can view the challenge. The card is a snapshot. Share the link for live availability.'),
    h('span',{role:'status'},message)));
 }
 function Lobby({queued=false,blocked,busy,join,recover,recovering,guide,benefits,refundPending}){
  const {q,error,update,at}=useLive();
  const {address,pvpQueueState}=useBattle(),account=useRef(null),review=useRef(null),locked=useRef(false);
  const [notice,tell]=useState(''),[pending,setPending]=useState(false);
  account.current=address;
  const id=invitation(location.search);
  const mode=state(q,queued?null:id,address);
  useEffect(()=>{review.current?.close();tell('')},[q?.id,address,id]);
  useEffect(()=>{account.current=address;return ()=>{account.current=null}},[address]);
  if(queued){
   if(refundPending||(pvpQueueState?.queueId&&pvpQueueState.queueId!==queue(50).queueId))return null;
   if(mode!=='mine')return h('p',{className:'gp-verify'},error?'Queue unavailable. Sharing paused.':'Sharing requires a confirmed 50 Growth queue entry.');
   return h(Sharing,{key:q.id,q,address,update});
  }
  const label={unknown:error?'Could not verify the queue':'Checking the queue…',expired:'This invitation has ended',mine:'You’re already waiting',open:'Arena open',waiting:'Challenger waiting'}[mode];
  const info={unknown:'Check again before joining.',expired:'A player joined, the challenger left or this link is invalid. You have not been charged.',mine:'Refresh your queue to see share and refund options.',open:'Join the queue, then invite an opponent.',waiting:'A player has entered the 50 Growth queue. The first eligible player to join gets the match.'}[mode];
  const allowed=!busy&&!pending&&!blocked&&['waiting','open'].includes(mode);
  async function approve(){
   if(!allowed||locked.current||!address)return;
   locked.current=true;setPending(true);review.current.close();
   try{
    // The original transaction path calls this again just before wallet submission.
    const check=async(fee,queueId,sender)=>{
      const now=await update();
      if(account.current!==address||sender!==address||queueId!==queue(50).queueId||
       String(fee)!=='3000000000'||invitation(location.search)!==id||!canJoin(q,now,id,address))
        throw Error('Queue, price or wallet changed. Review the current match before joining.');
    };
    await check(3000000000,queue(50).queueId,address);
    await join(check);
   }catch(e){tell(e.message)}
   finally{locked.current=false;setPending(false)}
  }
  return h('section',{className:'gp-lobby gp-'+mode,'aria-label':'PvP lobby'},
   h('div',{className:'gp-copy'},
    h('a',{href:'/battle/'},'‹ All battle modes'),
    h('h1',null,'PvP Battle Arena'),
    h('div',{className:'gp-status',role:'status'},label),h('p',null,info),
    h('div',{className:'gp-terms'},...['3 SUI|Entry','5 SUI|Winner','50|Growth'].map(pair=>{
     const [value,label]=pair.split('|');return h('div',{key:label},h('b',null,value),label)})),
    h('p',null,'NFTree required. 1 SUI of the 6 SUI pot funds TREE buybacks. Network gas is separate.'),
    h('div',{className:'gp-buttons'},btn('Card guide',guide),btn('TREE benefits',benefits))),
   h('div',{className:'gp-action'},
    mode==='expired'?h('a',{className:'gp-primary',href:base},'View current queue'):
    !address?h('div',null,h('h2',null,'Connect to play'),h(WalletChoices,{id})):
    h('div',null,h('h2',null,blocked?'Finish your active session':'Ready to play?'),
     mode!=='mine'&&btn(busy||pending?'Checking entry…':mode==='waiting'?'Review challenge · 3 SUI':'Review queue entry · 3 SUI',()=>review.current.showModal(),!allowed,'gp-primary'),
     btn(recovering?'Checking…':'Check my queue',recover,recovering||pending||busy)),
    h('p',{role:'status'},notice),
    h('div',{className:'gp-update'},at?'Checked '+new Date(at).toLocaleTimeString():'Live queue',btn('Refresh',()=>update(),pending||busy))),
   h('dialog',{ref:review,'aria-label':'Review PvP payment'},
     h('h2',null,'Review entry · 3 SUI'),
     h('p',null,'The wallet will request 3 SUI plus gas. The winner receives 5 SUI. The remaining 1 SUI funds TREE buybacks.'),
     h('p',null,'This is a public queue. If it changes during wallet approval, you may face another player or wait for a match. Refunds are available only while unmatched.'),
     h('div',{className:'gp-buttons'},btn('Cancel',()=>review.current.close()),btn('Continue to wallet',approve,!allowed,'gp-primary'))));
 }
 return {Lobby,Badge};
}
