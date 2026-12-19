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
const practice='https://nftree.net/battle/';
const free='Want to try it free first? No wallet needed. '+practice;
export function withPractice(caption){return caption+'\n\n'+free}
export function shareLinks(id){
 if(!valid(id))throw Error('Missing challenge');
 const url=destination(id),text='Think you can beat me? ⚔️ I’m in the Garden Battles PvP queue. First to 50 Growth takes 5 SUI. Bring an NFTree and 3 SUI + gas.';
 const link=(site,args)=>site+'?'+new URLSearchParams(args);
 const message=withPractice(text+'\n'+url);
 return {text,url,message,links:[
  ['Post on X',link('https://twitter.com/intent/tweet',{text:message})],
  ['Telegram',link('https://t.me/share/url',{url,text:withPractice(text)})],
  ['Facebook',link('https://www.facebook.com/sharer/sharer.php',{u:url})],
  ['Messages',(/iPad|iPhone|iPod/.test(globalThis.navigator?.userAgent||'')?'sms:&body=':'sms:?body=')+encodeURIComponent(message)]
 ]};
}
const poster='/battle/assets/arena/challenge.jpg';
// Clipboard image support is widest for PNG. Keep the smaller JPEG for downloads.
async function posterPng(){
 const image=new Image();
 image.src=poster;
 await image.decode();
 const canvas=document.createElement('canvas');
 canvas.width=image.naturalWidth;
 canvas.height=image.naturalHeight;
 canvas.getContext('2d').drawImage(image,0,0);
 return new Promise((resolve,reject)=>canvas.toBlob(
  blob=>blob?.type==='image/png'?resolve(blob):reject(Error('Poster unavailable')),'image/png'));
}
export async function copyPoster(clipboard,Item,encode=posterPng){
 if(!clipboard?.write||!Item||Item.supports?.('image/png')===false)return 'unsupported';
 try{
  // Start the write in the click handler, before awaiting image decoding (Safari).
  await clipboard.write([new Item({'image/png':encode()})]);
  return 'copied';
 }catch{return 'blocked'}
}
async function imageCard(){
 const response=await fetch(poster);
 if(!response.ok||!response.headers.get('content-type')?.startsWith('image/jpeg'))throw Error('Missing poster');
 return new File([await response.blob()],'Garden-Battles-PvP.jpg',{type:'image/jpeg'});
}
async function readBackup(queueId,signal){
 const response=await fetch('/.netlify/functions/garden-quick-queue',{signal,cache:'no-store',credentials:'omit'});
 if(!response.ok)throw Error('Backup unavailable');
 return response.json();
}
async function timedQueueRead(reader,queueId,signal,timeout){
 const controller=new AbortController();
 const abort=()=>controller.abort();
 signal.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,timeout);
 try{
  return await Promise.race([reader(queueId,controller.signal),new Promise((_,reject)=>{
   controller.signal.addEventListener('abort',()=>reject(Error('Queue read interrupted')),{once:true});
  })]);
 }finally{
  clearTimeout(timer);
  signal.removeEventListener('abort',abort);
 }
}
// Retry transport failures only. A contradictory object or price must stop entry.
export async function verifyQuickQueue({queueId,read,backup=readBackup,onRetry=()=>{},signal=new AbortController().signal,timeout=5200}){
 for(const [index,reader] of [read,backup,read].entries()){
  if(signal.aborted)throw Error('Cancelled');
  let data;
  try{
   data=await timedQueueRead(reader,queueId,signal,timeout);
   if(!data)throw Error('Missing response');
  }catch(error){
   if(signal.aborted||index===2)throw error;
   if(index===0)onRetry();
   continue;
  }
  if(signal.aborted||!/^\d+$/.test(data.version))throw Error('Unverified queue version');
  return {...parseQueue(data,queueId),version:String(data.version)};
 }
}
export function acceptSnapshot(last,next){
 if(last&&(BigInt(next.version)<BigInt(last.version)||
   (next.version===last.version&&(next.id!==last.id||next.player!==last.player))))
  throw Error('Outdated queue response');
 return next;
}
export function createLobby({React,read,queue,Wallet,useBattle,nightly,phantom}){
 const {createElement:h,useState,useRef,useEffect}=React;
 const btn=(label,onClick,disabled=false,cls='')=>h('button',{type:'button',onClick,disabled,className:cls},label);
 async function inspect(onRetry,signal){
  const q=queue(50);
  if(!q.queueId||q.queueType!=='v3')throw Error('Quick Match unavailable');
  return verifyQuickQueue({queueId:q.queueId,read,onRetry,signal});
 }
 function useLive(){
  const [snap,set]=useState({}),active=useRef(null),latest=useRef(null);
  async function update(){
   if(document.hidden)return null;
   active.current?.abort();
   const request=new AbortController();
   active.current=request;
   const {signal}=request;
   set(prev=>({...prev,checking:true}));
   try{
    const next=await inspect(()=>set({retrying:true,checking:true}),signal);
    if(signal.aborted)return null;
    const q=acceptSnapshot(latest.current,next);
    latest.current=q;
    set({q,at:Date.now()});
    return q;
   }catch{
    if(!signal.aborted)set({error:true});
    return null;
   }finally{if(active.current===request)active.current=null}
  }
  useEffect(()=>{
   function refresh(){
    if(document.hidden){active.current?.abort();set({})}
    else if(!active.current)update();
   }
   refresh();
   const timer=setInterval(refresh,delay);
   document.addEventListener('visibilitychange',refresh);
   window.addEventListener('online',refresh);
   return ()=>{
    active.current?.abort();
    clearInterval(timer);
    document.removeEventListener('visibilitychange',refresh);
    window.removeEventListener('online',refresh);
   };
  },[]);
  return {...snap,update};
 }
 function Badge(){
  const {q,error,retrying}=useLive(),{address}=useBattle();
  const status=state(q,null,address);
  return h('span',{className:'gp-badge gp-'+status,'aria-live':'polite'},
   retrying?'Reconnecting to arena…':error?'Queue status unavailable':q?({mine:'You are queued',waiting:'● Challenger waiting',open:'Queue open'})[status]:'Checking queue…');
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
  const prompt=useRef(null),[copyState,setCopyState]=useState('idle');
  const {url,message:captionText,links}=shareLinks(q.id);
  const xUrl=links.find(([name])=>name==='Post on X')[1];
  async function prepareX(){
   if(copyState==='copying')return;
   setCopyState('copying');
   if(!prompt.current.open)prompt.current.showModal();
   setCopyState(await copyPoster(navigator.clipboard,globalThis.ClipboardItem));
  }
  async function open(){
   const live=await update();
   if(live?.id!==q.id||state(live,null,address)!=='mine'||!dialog.current)return;
   tell('');dialog.current.showModal();
   imageCard().then(save).catch(()=>tell('Artwork unavailable. You can still share the link.'));
  }
  async function copy(){try{await navigator.clipboard.writeText(url);tell('Invitation link copied.')}catch{tell('Select and copy the link above.')}}
  const photo={title:'Garden Battles',text:captionText,files:[file]};
  const withArt=file&&navigator.canShare?.(photo);
  async function native(){
   try{const args=withArt?photo:{title:'Garden Battles',text:captionText};
    await navigator.share(args);
   }catch(e){if(e.name!=='AbortError')tell('Try Copy link or download the card.')}
  }
  async function caption(){
   try{await navigator.clipboard.writeText(captionText);tell('Caption and challenge link copied.')}
   catch{tell('Copy the caption and link from the caption above.')}
  }
  return h('div',{className:'gp-sharing'},btn('Share challenge ↗',open,false,'gp-primary'),
   h('dialog',{ref:dialog,'aria-label':'Share PvP challenge'},
    h('div',{className:'gp-share-head'},h('h2',null,'Invite an opponent'),btn('Close',()=>dialog.current.close())),
    h('div',{className:'gp-share-body'},
     h('img',{src:poster,width:1080,height:1350,loading:'lazy',alt:'Two Garden Battles trees face off. Think you can beat me?'}),
     h('div',null,
      h('textarea',{readOnly:true,rows:5,value:captionText,'aria-label':'Challenge caption',onFocus:e=>e.target.select()}),
      h('input',{readOnly:true,value:url,'aria-label':'Invitation link',onFocus:e=>e.target.select()}),
      h('div',{className:'gp-buttons'},
       btn(copyState==='copying'?'Copying poster…':'Copy poster for X',prepareX,copyState==='copying','gp-primary'),
       btn('Copy caption + link',caption),
       h('a',{href:poster,download:'Garden-Battles-PvP.jpg'},'Save poster'),
       ...links.filter(([title])=>title!=='Post on X').map(([title,href])=>h('a',{key:title,href,target:href.startsWith('sms:')?undefined:'_blank',rel:'noopener noreferrer'},title)),
       navigator.share&&btn(withArt?'Share with poster':'Share link',native),
       btn('Copy link',copy)),
      h('span',{role:'status'},message),
      h('p',null,'For Facebook, paste the copied caption into your post.'))),
    h('dialog',{ref:prompt,className:'gp-x-help','aria-label':'Post on X'},
     h('div',{className:'gp-share-head'},h('h2',null,'Post on X'),btn('Back',()=>prompt.current.close())),
     h('div',{role:'status'},copyState==='copying'?'Copying poster…':
      copyState==='copied'?'Poster copied. Your caption and links are ready.':
      copyState==='blocked'?'The browser couldn’t copy the poster.':'This browser can’t copy images.'),
     copyState==='copied'&&h('p',null,'Open X and paste at the end of the caption. Use Ctrl+V, ⌘V on Mac, or hold and tap Paste on mobile.'),
     copyState!=='copying'&&h('div',{className:'gp-buttons'},
      h('a',{className:'gp-primary',href:xUrl,target:'_blank',rel:'noopener noreferrer'},'Open X ↗'),
      copyState!=='unsupported'&&btn('Copy poster again',prepareX),
      withArt&&btn('Share with poster',native),
      h('a',{href:poster,download:'Garden-Battles-PvP.jpg'},'Save poster')),
     copyState!=='copying'&&h('p',null,(withArt?'Or use Share with poster and select X. ':'')+'Can’t paste? Save the poster and use the photo icon in X.'))));
 }
 function Lobby({queued=false,blocked,busy,join,recover,recovering,guide,benefits,refundPending}){
  const {q,error,update,at,checking,retrying}=useLive();
  const {address,pvpQueueState}=useBattle(),account=useRef(null),review=useRef(null),locked=useRef(false);
  const [notice,tell]=useState(''),[pending,setPending]=useState(false);
  account.current=address;
  const id=invitation(location.search);
  const mode=state(q,queued?null:id,address);
  useEffect(()=>{review.current?.close();tell('')},[q?.id,address,id]);
  useEffect(()=>{account.current=address;return ()=>{account.current=null}},[address]);
  if(queued){
   if(refundPending||(pvpQueueState?.queueId&&pvpQueueState.queueId!==queue(50).queueId))return null;
   if(mode!=='mine')return h('p',{className:'gp-verify'},retrying?'Reconnecting to arena…':error?'Queue unavailable. Sharing paused.':'Sharing requires a confirmed 50 Growth queue entry.');
   return h(Sharing,{key:q.id,q,address,update});
  }
  const label={unknown:retrying?'Reconnecting to arena…':error?'Queue temporarily unavailable':'Checking the queue…',expired:'This invitation has ended',mine:'You’re already waiting',open:'Arena open',waiting:'Challenger waiting'}[mode];
  const info={unknown:error?'Entry paused. Retry now or wait for the next automatic check.': 'Checking the live queue before enabling paid entry.',expired:'A player joined, the challenger left or this link is invalid. You have not been charged.',mine:'Refresh your queue to see share and refund options.',open:'Join the queue, then invite an opponent.',waiting:'A player has entered the 50 Growth queue. The first eligible player to join gets the match.'}[mode];
  const allowed=!checking&&!recovering&&!busy&&!pending&&!blocked&&['waiting','open'].includes(mode);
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
   h('div',{className:'gp-rail'},
    h('a',{href:'/battle/'},'‹ Battle modes'),
    h('div',{className:'gp-status',role:'status'},label)),
   h('div',{className:'gp-stage'},
    h('div',{className:'gp-scene','aria-hidden':true},
     h('img',{src:'/battle/assets/arena/guardian.webp',alt:''}),
     h('strong',null,'VS'),
     h('img',{src:'/battle/assets/arena/challenger.webp',alt:''})),
    h('div',{className:'gp-bill'},
     h('img',{src:'/battle/assets/arena/logo.webp',alt:'The Garden Battles'}),
     h('h1',null,'PvP Arena'),
     h('div',{className:'gp-stakes'},'Winner takes ',h('b',null,'5 SUI')),
     h('div',{className:'gp-goal'},'First to 50 Growth'))),
   h('div',{className:'gp-action'},
    h('p',{className:'gp-summary'},blocked?'Finish your active session before joining.':info),
    mode==='expired'?h('a',{className:'gp-primary',href:base},'View current queue'):
    !address?h('details',{className:'gp-connect',open:id!==null},
      h('summary',{className:'gp-primary'},'Connect to play · 3 SUI'),h('a',{className:'gp-free',href:practice},'Try Free Practice without a wallet →'),h(WalletChoices,{id})):
    mode!=='mine'&&btn(mode==='unknown'?(error?'Entry paused':'Verifying queue…'):busy||pending?'Checking entry…':mode==='waiting'?'Review challenge · 3 SUI':'Enter arena · 3 SUI',()=>review.current.showModal(),!allowed,'gp-primary'),
    h('div',{role:'status'},notice),
    h('p',{className:'gp-rules'},'NFTree required · 3 SUI per player + gas · 1 SUI of the pot funds TREE buybacks.')),
   h('a',{className:'gp-free',href:practice},'Want to try it free first? ',h('b',null,'Play Free Practice →')),
   h('div',{className:'gp-tools'},btn('Card guide',guide),btn('TREE benefits',benefits),
    address&&btn(recovering?'Checking…':'Check my queue',recover,recovering||pending||busy),
    btn(checking?'Checking…':error?'Retry now':'Refresh',()=>update(),checking||pending||busy),at&&h('small',null,'Checked '+new Date(at).toLocaleTimeString())),
   h('dialog',{ref:review,'aria-label':'Review PvP payment'},
     h('h2',null,'Review entry · 3 SUI'),
     h('p',null,'The wallet will request 3 SUI plus gas. The winner receives 5 SUI. The remaining 1 SUI funds TREE buybacks.'),
     h('p',null,'This is a public queue. If it changes during wallet approval, you may face another player or wait for a match. Refunds are available only while unmatched.'),
     h('div',{className:'gp-buttons'},btn('Cancel',()=>review.current.close()),btn('Continue to wallet',approve,!allowed,'gp-primary'))));
 }
 return {Lobby,Badge,withPractice};
}
