import {createLockPanel} from './tree-lock-status.mjs';
// This module only presents the existing game's state and opens navigation.
// No signing, transaction construction or wallet persistence lives here.
const root='/battle/', bot=root+'garden-bot', pvp=root+'pvp', daily=root+'trials/', ranks=root+'leaderboard/';
const tree='https://tree-token.xyz/';
export function walletDestination(path){
  return 'https://nftree.net'+(/^\/battle\/garden-bot\/?$/.test(path)?bot:
    /^\/battle\/pvp\/?$/.test(path)?pvp:root);
}
export function resumeTarget(address,battle,queue){
  const user=address?.toLowerCase();
  if(!user) return null;
  if(battle?.battleId && !battle.finished && !battle.winner &&
    [battle.player1,battle.player2].some(v=>v?.toLowerCase()===user)){
    return {id:battle.battleId,url:battle.isBotBattle?bot:pvp,
      label:battle.isBotBattle?'Resume Garden Bot':'Resume PvP battle'};
  }
  if(queue?.queueId && queue.player?.toLowerCase()===user)
    return {id:queue.queueId,url:pvp,label:'Resume PvP queue'};
  return null;
}
export function wantsPractice(mode,search,active){
  return mode==='garden-bot' && !active && new URLSearchParams(search).get('practice')==='1';
}
export function createShell({useWallet,useCache,submit,useAccount,useQuery,eligibility,useBalance,Badge,React,Wallet,Link,useBattle,useClient,readBattle,readQueue,Crest}){
 const {createElement:h,useState,useRef,useEffect}=React;
 const LockPanel=createLockPanel({React,useWallet,useCache,submit,useAccount,useQuery,eligibility,useBalance});
 function Header({page,guard,profile,refund,cards,benefits,shop,active=false,playing=false}){
  const account=useAccount?.(),compact=active||playing||page==="trial";
  const guide=useRef(null), more=useRef(null), lockArea=useRef(null);
  const link=(href,label,cls,current)=>h(Link,{href,className:cls,'aria-current':current?'page':undefined},label);
  const out=(href,label)=>h('a',{href,target:'_blank',rel:'noopener noreferrer'},label);
  const action=(label,fn,cls)=>h('button',{type:'button',className:cls,onClick:fn},label);
  const show=()=>guide.current.showModal();
  const open=fn=>()=>{guide.current.close();fn()};
  const home=out(tree,'TREE Home'),arcade=out(tree+'play/','TREE Arcade'),dailyTree=out(tree+'play/#daily','Daily');
  useEffect(()=>{
    const close=e=>{if(!more.current?.open)return;
      if(e.key==='Escape'){more.current.open=false;more.current.querySelector('summary').focus()}
      else if(e.type==='pointerdown'&&!more.current.contains(e.target))more.current.open=false};
    document.addEventListener('keydown',close);document.addEventListener('pointerdown',close);
    return ()=>{document.removeEventListener('keydown',close);document.removeEventListener('pointerdown',close)};
  },[]);
  return h('header',{className:'gs-head'+(active?' gs-playing':''),
   onClickCapture:e=>{
    const a=e.target.closest('a[href]');
    if(a && guard && a.target!=='_blank' && !e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!guard()){
      e.preventDefault();e.stopPropagation();
    }
   }},
   h('div',{className:'gs-line'},
    h('a',{href:tree,target:'_blank',rel:'noopener noreferrer',className:'gs-brand','aria-label':'Thickquidity • TREE Home'},
     h('img',{src:root+'assets/thick.png',alt:'',width:40,height:40}),
     h('span',null,'THICKQUIDITY',h('small',null,'TREE ON SUI'))),
    h('nav',{'aria-label':'TREE ecosystem',className:'gs-ecosystem'},home,arcade,dailyTree,out('https://nftree.net/','NFTree')),
    h('details',{ref:more,className:'gs-more'},h('summary',null,'Menu ▾'),
     h('div',{className:'gs-dropdown',onClick:e=>{if(e.target.closest('a,button'))more.current.open=false}},
      compact&&account&&h('button',{type:'button',className:'glt-menu',onClick:()=>lockArea.current?.()},'My TREE'),
      h('div',{className:'gs-compact'},home,arcade,dailyTree,out('https://nftree.net/','NFTree')),
      active&&h('div',{className:'gs-in-game'},link(root,'Battle modes'),link(daily,'Daily Trial'),link(ranks,'Rankings'),action('Guide',show)),
      out(tree+'community/','TREE Community'),out('https://nftree.net/grove','My collection'),
      shop?action('Get an NFTree',shop):out('https://nftree.net/marketplace/','NFTree marketplace'),
      benefits&&action('TREE battle benefits',benefits),cards&&action('Card guide',cards),
      link(root+'canopy-clash','Canopy Clash • Soon'))),
    h('div',{className:'gs-wallet'},h(Wallet,{connectText:'Connect Wallet'}))),
   h('div',{className:'gs-navline'},h('nav',{'aria-label':'Garden Battles',className:'gs-tabs'},
    link(root,'Garden Battles','gs-title'),link(root,'Play','gs-tab',page==='play'),
    link(daily,'Daily Trial','gs-tab',page==='trial'),link(ranks,'Rankings','gs-tab',page==='ranks'),
    action('Guide',show,'gs-tab'))),
   h('div',{className:'gs-tools'},!compact&&account&&h(LockPanel,{account}),refund,profile&&h('details',null,h('summary',null,'Player stats & benefits'),profile)),
   compact&&account&&h(LockPanel,{account,openRef:lockArea}),
   h('dialog',{ref:guide,className:'gs-guide','aria-label':'Garden Battles guide'},
    action('Close',()=>guide.current.close(),'gs-close'),h('small',null,'GARDEN BATTLES'),h('h2',null,'How to play'),
    h('p',null,'Choose one card each turn. Reach the Growth target before your opponent. A locked card shows when you can play it again.'),
    h('p',null,h('b',null,'Growth '),'builds your tree. ',h('b',null,'Attack '),'slows your opponent. ',h('b',null,'Hybrid '),'combines effects. Check the last move before playing.'),
    h('p',null,'Practice is free and unranked. Ranked Bot requires an NFTree. PvP costs 3 SUI per player. Network gas is separate. Daily Trials have their own rules.'),
    cards&&action('Browse cards',open(cards),'gs-cta'),benefits&&action('Fifth card & rerolls',open(benefits),'gs-text')))
 }
 function usePractice(mode,blocked,start){
   const consumed=useRef(false);
   useEffect(()=>{
     if(consumed.current||mode!=='garden-bot')return;
     const url=new URL(location.href);
     if(!url.searchParams.has('practice'))return;
     consumed.current=true;
     const play=wantsPractice(mode,url.search,blocked);
     url.searchParams.delete('practice');
     history.replaceState(history.state,'',url.pathname+url.search+url.hash);
     if(play)start();
   },[mode,blocked,start]);
 }
 function Hub(){
   const {address,battleState:battle,pvpQueueState:queue,isBattleRefreshPending}=useBattle();
   const client=useClient(), [check,setCheck]=useState(null), [nonce,retry]=useState(0);
   const candidate=resumeTarget(address,battle,queue);
   const key=candidate?JSON.stringify([address,candidate.id,candidate.label,nonce]):null;
   useEffect(()=>{
     if(!key){setCheck(null);return}
     let stale=false;
     const id=candidate.id;
     const isBattle=id===battle?.battleId;
     const timer=setTimeout(()=>{if(!stale)setCheck({key,error:true})},10000);
     (async()=>{
      try {
       const data=await (isBattle?readBattle(client,id):readQueue(client,address));
       if(!data&&isBattle)throw Error('unavailable');
       const match=resumeTarget(address,isBattle?data:null,isBattle?null:data);
       if(!stale)setCheck({key,match:match?.id===id?match:null});
      } catch {if(!stale)setCheck({key,error:true})}
      finally {clearTimeout(timer)}
     })();
     return ()=>{stale=true;clearTimeout(timer)};
   },[key,client]);
   const result=key&&check?.key===key?check:null;
   const match=result?.match;
   const busy=address&&((key&&!result)||isBattleRefreshPending);
   const tile=(type,tag,title,copy,cta,url)=>h('a',{href:url,className:'gs-tile gs-'+type},
     h('div',null,
       type==='arborist-trials'
         ? h('img',{className:'gs-trials-logo',src:root+'assets/arborist-trials-logo.webp',width:1600,height:533,alt:''})
         : h(Crest,{type,alt:''}),
       h('small',null,tag)),
     h('h2',null,title),h('p',null,copy),type==='pvp-battle'&&Badge&&h(Badge),h('strong',null,cta+' →'));
   return h('div',{className:'gs-hub'},h(Header,{page:'play'}),
    h('main',{className:'gs-main'},
     h('div',{'aria-live':'polite'},busy?h('p',{className:'gs-notice'},'Checking your current session…'):
      result?.error?h('div',{className:'gs-notice'},'Could not confirm your current match. ',h('button',{onClick:()=>retry(i=>i+1)},'Check again')):null),
     h('section',{className:'gs-hero'},
      h('div',null,h('small',null,match?'ACTIVE SESSION • '+address.slice(0,6)+'…'+address.slice(-4):'FREE PRACTICE   /   NO WALLET'),
       h('h1',null,match?'Welcome back.':'Beat the Garden Bot.'),
       h('p',null,match?'Return to your current session with this wallet.':'Pick a card each turn. Reach 50 Growth first to win.'),
       busy?h('span',{className:'gs-caption'},'Waiting for session status'):h('a',{className:'gs-cta',href:match?.url||bot+'?practice=1'},match?match.label+' →':'Start free practice →'),
       !busy&&h('span',{className:'gs-caption'},match?'No new entry':'No rewards or ranked score')),
      h('img',{src:root+'assets/battle-trees/'+(match?.url===pvp?'player':'garden-bot')+'-stage-3.png',alt:''})),
     h('div',{className:'gs-choices'},
      tile('garden-bot','Solo · NFTree required','Ranked Garden Bot','Build your battle record. No entry fee. Network gas may apply.','Open Garden Bot',bot),
      tile('arborist-trials','Daily challenge','Arborist Trials','Practice today’s rules for free. One official score per eligible wallet per day.','See today’s trial',daily),
      tile('pvp-battle','Paid · NFTree required','Player vs. player','3 SUI per player. Winner receives 5 SUI. 1 SUI goes to TREE buybacks. Gas is separate.','Review PvP entry',pvp)),
     h('footer',null,h('a',{href:root+'canopy-clash'},'Canopy Clash · Coming soon ↗'),h('a',{href:tree+'play/'},'Back to TREE Arcade ↗'))))
 }
 return {Header,Hub,usePractice};
}
