// Only synthetic wallets, objects and receipts. Never load the browser client.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const env=process.env;
if (env.NETLIFY!=='true'||env.CONTEXT!=='production'||env.BRANCH!=='main'||
    env.SITE_ID!=='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'||env.URL?.replace(/\/$/,'')!=='https://nftree.net')
  throw Error('Only run on the NFTree.net production builder');
const assets=new URL('../public/battle/assets/',import.meta.url);
let moduleName;
for(const file of ['index-tree-lock-v16.js','garden-bot-same-origin-preview.js','pvp-mobile-preview.js']){
  const js=readFileSync(new URL(file,assets),'utf8');
  execFileSync(process.execPath,['--input-type=module','--check'],{input:js,stdio:['pipe','ignore','ignore']});
  const name=js.match(/^import .* from "\.\/(end-actions-[a-f0-9]+\.mjs)"/)?.[1];
  assert.ok(name);
  moduleName??=name;
  assert.equal(name,moduleName);
  for(const marker of ['if(I===null)return;','submit:rc','terminalAction("timeout")','terminalAction("forfeit")','terminalAction("admin",winner)','fetch.bind(globalThis)']) assert.ok(js.includes(marker));
}
const url=new URL(moduleName,assets);
assert.equal(moduleName,'end-actions-'+createHash('sha256').update(readFileSync(url)).digest('hex').slice(0,12)+'.mjs');
const {endBattle}=await import(url);
const digest='A'.repeat(43);
const receipt={digest,effects:{status:'SUCCESS'}};
function fixture(version='bot-v2',winner='second'){
  const battle={battleId:'fictional',battleVersion:version,player1:'first',player2:'second',turn:1,lastMoveMs:1000};
  const final={...battle,winner,finished:true,lastTransactionDigest:digest};
  const ctx={battle,final,wallet:{},account:{address:'first'},config:{PACKAGE_ID:'fake',MODULE:'game',CONFIG_ID:'config',CHAIN:'mock'},
    requests:0,updates:0,current:()=>true,epoch:()=>86401000,wait:()=>{},
    read:()=>ctx.requests?final:battle,receipt:()=>receipt,
    Transaction:class {
      object(id){return id}
      pure={address:a=>a};
      moveCall(call){ctx.call=call}
      setSender(a){ctx.sender=a}
      toJSON(){return '{}'}
    },
    submit:async(w,o)=>{ctx.requests++;await o.transaction.toJSON();return {digest}},
    apply:(state,d)=>{assert.equal(state,final);assert.equal(d,digest);ctx.updates++}};
  return ctx;
}
for(const [version,suffix] of Object.entries({legacy:'','bot-v2':'_ranked_bot_v2','pvp-v2':'_pvp_v2','pvp-v3':'_pvp_v3'})){
  for(const [kind,method,winner,assign] of [['forfeit','surrender','second'],['timeout','claim_timeout_win','first'],['admin','admin_force_close',null],['admin','admin_force_close','second',true]]){
    if(assign&&version==='bot-v2')continue;
    const c=fixture(version,winner);
    await endBattle(kind,assign?winner:undefined,c);
    assert.equal(c.call.target,'fake::game::'+method+suffix+(assign?'_with_winner':''));
    assert.deepEqual(c.call.arguments,['fictional',...(kind==='admin'?['config']:[]),...(assign?[winner]:[])]);
    assert.deepEqual([c.requests,c.updates,c.sender],[1,1,'first']);
  }
}
for(const [kind,change,error,count=0,winner] of [
 ['timeout',c=>c.epoch=()=>600999,/not reached/],
 ['timeout',c=>c.epoch=()=>NaN,/Unable to verify/],
 ['timeout',c=>Object.assign(c.battle,{battleVersion:'pvp-v2',turn:0}),/your turn/],
 ['admin',()=>{},/winner/,0,'second'],
 ['forfeit',c=>c.battle.finished=true,/ended/],
 ['forfeit',c=>c.account.address='other',/playing/],
 ['forfeit',c=>c.read=()=>null,/verify/],
 ['forfeit',c=>c.submit=()=>{c.requests++;throw {code:4001}},/cancelled/,1],
 ['forfeit',c=>c.submit=()=>{c.requests++;throw Error('Failed to fetch')},/unconfirmed/,1],
 ['forfeit',c=>c.receipt=()=>null,/unconfirmed/,1],
 ['forfeit',c=>c.receipt=()=>({...receipt,digest:'other'}),/unconfirmed/,1],
 ['forfeit',c=>c.receipt=()=>({digest,effects:{status:'FAILURE'}}),/rejected/,1],
 ['forfeit',c=>c.final.winner='first',/unconfirmed/,1],
 ['forfeit',c=>c.final.finished=false,/unconfirmed/,1],
 ['forfeit',c=>c.final.lastTransactionDigest='other',/unconfirmed/,1]
]){
  const c=fixture();change(c);
  await assert.rejects(endBattle(kind,winner,c),error);
  assert.deepEqual([c.requests,c.updates],[count,0]);
}
const c=fixture();
let reads=0;
c.receipt=()=>++reads===3?receipt:null;
const pending=endBattle('forfeit',undefined,c);
await assert.rejects(endBattle('admin',undefined,c),/awaiting confirmation/);
await pending;
assert.deepEqual([reads,c.requests,c.updates],[3,1,1]);
console.log('Garden Battles terminal actions passed synthetic production checks.');

// Exercise the desktop ref with synthetic geometry only.
const {alignBoard}=await import(new URL('desktop-board.mjs',assets));
const css=readFileSync(new URL('desktop-board.css',assets),'utf8');
assert.match(css,/@media screen and \(min-width: 1024px\)/);
for(const route of ['','garden-bot/','garden-bot-preview/','pvp-preview/','trials/','leaderboard/']){
  const html=readFileSync(new URL('../'+route+'index.html',assets),'utf8');
  assert.ok(html.includes('/battle/assets/desktop-board.css'));
  const src=html.match(/src="\/battle\/assets\/((?:index-tree-lock-v16|garden-bot-same-origin-preview|pvp-mobile-preview)\.js)/)?.[1];
  assert.ok(src && readFileSync(new URL(src,assets),'utf8').includes('ref:gardenAlignBoard'));
}
for(const [width,height,top,bottom,expected] of [
  [390,844,200,1200,null],[1366,768,260,870,'board'],[1366,768,240,708,'board'],[1280,720,240,1000,'turn'],[1366,768,200,975,'turn'],[1920,1080,100,800,null]
]){
  let scrolled=null;
  globalThis.window={matchMedia:()=>({matches:width>=1024})};
  globalThis.innerHeight=height;
  globalThis.requestAnimationFrame=fn=>fn();
  const board={getBoundingClientRect:()=>({top}),scrollIntoView:()=>scrolled='board'};
  alignBoard({isConnected:true,closest:()=>board,querySelector:selector=>
    selector==='.gb-turn-command' ? {scrollIntoView:()=>scrolled='turn'} : {getBoundingClientRect:()=>({bottom})},
    scrollIntoView:()=>scrolled='options'});
  assert.equal(scrolled,expected);
}
console.log('Desktop battle entry and asset checks passed.');

// Phase 1. Keep these checks inside the existing NFTree.net-only production gate.
const {resumeTarget,walletDestination,wantsPractice,createShell}=await import(new URL('garden-shell.mjs',assets));
const player='0xabc', opponent='0xdef';
const game={battleId:'example',player1:player,player2:opponent,isBotBattle:true,finished:false};
const queue={queueId:'queue',player};
assert.equal(resumeTarget(undefined,game,queue),null);
assert.equal(resumeTarget('unrelated',game,queue),null);
assert.equal(resumeTarget(player.toUpperCase(),game,queue).url,'/battle/garden-bot');
assert.equal(resumeTarget(opponent,{...game,isBotBattle:false},null).url,'/battle/pvp');
assert.equal(resumeTarget(player,{...game,finished:true},null),null);
assert.equal(resumeTarget(player,{...game,winner:opponent},null),null);
assert.equal(resumeTarget(player,null,queue).label,'Resume PvP queue');
assert.equal(resumeTarget(player,null,{...queue,player:opponent}),null);
assert.equal(wantsPractice('garden-bot','?practice=1',false),true);
assert.equal(wantsPractice('garden-bot','?practice=1',true),false);
assert.equal(wantsPractice('pvp','?practice=1',false),false);
assert.equal(wantsPractice('garden-bot','',false),false);
for(const mode of ['garden-bot','pvp']){
 assert.equal(walletDestination('/battle/'+mode+'/'),'https://nftree.net/battle/'+mode);
}
for(const path of ['//outside.example','/battle/pvp/other','/battle/garden-bot-preview','/battle/pvp?redirect=x']){
 assert.equal(walletDestination(path),'https://nftree.net/battle/');
}
const chrome=readFileSync(new URL('garden-shell.css',assets),'utf8');
assert.ok(chrome.includes('.gs-playing .gs-in-game'));
assert.ok(css.includes('grid-area: 9 / 1 / 10 / -1'));
for(const entry of ['','garden-bot/','garden-bot-preview/','pvp-preview/','leaderboard/','trials/']){
 const html=readFileSync(new URL('../'+entry+'index.html',assets),'utf8');
 assert.ok(html.includes('/battle/assets/garden-shell.css'));
}
for(const name of ['index-tree-lock-v16.js','garden-bot-same-origin-preview.js','pvp-mobile-preview.js']){
 const client=readFileSync(new URL(name,assets),'utf8');
 for(const part of ['GardenShell.Hub','GardenShell.usePractice','page:"trial",guard:fe','button-emergency-refund','gardenWalletDestination(location.pathname)','button-start-practice-battle','GardenShell.Header']){
   assert.ok(client.includes(part),name+' missing '+part);
 }
}
for(const name of ['thick.png','battle-trees/player-stage-3.png','battle-trees/garden-bot-stage-3.png'])
 assert.ok(readFileSync(new URL(name,assets)).length>0);
// Exercise both presentation functions without mounting a chain provider.
const virtual={createElement:(type,props,...children)=>({type,props,children}),
  useState:value=>[value,()=>{}],useEffect:()=>{},useRef:value=>({current:value})};
const ui=createShell({React:virtual,Wallet:'test-wallet',Link:'test-link',Crest:'test-crest',useBattle:()=>({}),useClient:()=>null});
const hubText=JSON.stringify(ui.Hub());
assert.ok(hubText.includes('/battle/garden-bot?practice=1'));
assert.ok(hubText.includes('3 SUI per player'));
const barText=JSON.stringify(ui.Header({page:'trial',active:true,refund:'refund-control'}));
for(const label of ['Daily Trial','Guide','Rankings','test-wallet','refund-control','TREE Arcade'])
 assert.ok(barText.includes(label));
console.log('Garden Battles Phase 1 navigation, session, wallet destinations and practice checks passed.');

// Offline fixtures only within this official Netlify build. No Telegram requests.
const {parseQueue,state,invitation,destination,canJoin,shareLinks,walletLinks}=await import(new URL('pvp-lobby.mjs',assets));
const {deliveryKey,pendingRoutes,pvpUrl,receiptLabel}=await import('./pvp-delivery.mjs');
const quick='0xb380a69e611ad7636f2b7993fab6656c272c0802fd7a6ec35448a58956a0c38f';
const sample=(waiting,target_growth=50)=>({objectId:quick,previousTransaction:digest,content:{fields:{waiting,target_growth}}});
const slot={player,entry_fee_snapshot:'3000000000'};
const live=parseQueue(sample(slot),quick);
for(const waiting of [null,[],{vec:[]},{fields:{vec:[]}}]){
 const open=parseQueue(sample(waiting),quick);
 assert.equal(state(open,null,player),'open');
 assert.equal(state(open,digest,player),'expired');
 assert.equal(canJoin(live,open,digest,opponent),false);
}
for(const waiting of [{fields:slot},{vec:[slot]},[slot],{fields:{vec:[{fields:slot}]}}]){
 assert.deepEqual(parseQueue(sample(waiting),quick),live);
}
for(const invalid of [sample({}),sample([slot,slot]),sample(slot,75),sample({...slot,entry_fee_snapshot:1}),sample(undefined),null]){
 assert.throws(()=>parseQueue(invalid,quick));
}
assert.equal(state(null,digest,opponent),'unknown');
assert.equal(state(live,digest,player),'mine');
assert.equal(state(live,digest,opponent),'waiting');
assert.equal(canJoin(live,live,digest,player),false);
assert.equal(canJoin(live,live,digest,opponent),true);
assert.equal(canJoin(live,{...live,id:'C'.repeat(43)},digest,opponent),false);
assert.equal(canJoin(live,live,null,null),false);
for(const bad of ['?invite=','?invite=//example.invalid','?invite='+digest+'&invite='+digest]){
 assert.equal(state(live,invitation(bad),opponent),'expired');
}
const share=shareLinks(digest);
assert.equal(share.url,destination(digest));
assert.equal(invitation(new URL(share.url).search),digest);
assert.equal(share.links.length,4);
assert.throws(()=>shareLinks('bad'));
const mobile=walletLinks(digest,encodeURIComponent,encodeURIComponent);
for(const href of Object.values(mobile))assert.equal(decodeURIComponent(href),share.url);
const alert={queueId:quick,targetGrowth:50,entryFeeMist:3000000000,previousTransaction:digest};
assert.equal(pvpUrl(alert,'fallback'),share.url);
assert.throws(()=>pvpUrl({...alert,previousTransaction:null},'fallback'));
const topic={chatId:'@cryptoarborist',messageThreadId:115319},channel={chatId:'@thickquidity'};
assert.equal(receiptLabel({username:'cryptoarborist'},115319),'cryptoarborist/115319');
assert.equal(receiptLabel({username:'cryptoarborist'},111),'other');
assert.equal(receiptLabel({username:'thickquidity'},null),'thickquidity');
const routes=[topic,channel],receipts=[{route:deliveryKey(channel),message_id:'123',attempts:1},{route:deliveryKey(topic),message_id:null,attempts:1,retry_at:110}];
assert.deepEqual(pendingRoutes(routes,[],false,1),routes);
assert.deepEqual(pendingRoutes(routes,[],true,1),[]);
assert.deepEqual(pendingRoutes(routes,receipts,true,100),[]);
assert.deepEqual(pendingRoutes(routes,receipts,true,120),[topic]);
assert.deepEqual(pendingRoutes(routes,[{...receipts[1],retry_at:null}],false,120),[]);
assert.deepEqual(pendingRoutes(routes,[{...receipts[1],attempts:3}],false,120),[]);
assert.ok(hubText.includes('arborist-trials-logo.webp'));
for(const file of ['index-tree-lock-v16.js','garden-bot-same-origin-preview.js','pvp-mobile-preview.js']){
 const client=readFileSync(new URL(file,assets),'utf8');
 for(const anchor of ['PvpUI.Badge','PvpUI.Lobby','await gardenReview(Y,_.queueId,U)','const ae=await u(I,Hf,gardenReview)',quick])assert.ok(client.includes(anchor),anchor);
}
console.log('PvP availability, invitations, mobile routing and Telegram delivery fixtures passed.');

// Production-only checks for the social invitation and free practice fallback.
const freePlayUrl='https://nftree.net/battle/';
assert.ok(share.message.endsWith(freePlayUrl)&&share.message.includes(share.url));
const intents=Object.fromEntries(share.links);
assert.equal(new URL(intents['Post on X']).searchParams.get('text'),share.message);
assert.equal(new URL(intents.Telegram).searchParams.get('url'),share.url);
assert.ok(new URL(intents.Telegram).searchParams.get('text').endsWith(freePlayUrl));
assert.equal(new URL(intents.Facebook).searchParams.get('u'),share.url);
assert.ok(decodeURIComponent(intents.Messages).endsWith(freePlayUrl));
assert.ok(share.message.replace(/https:\/\/[^\s]+/g,'x'.repeat(23)).length<275);
const arenaPage=readFileSync(new URL('../arena-entry.html',assets),'utf8');
for(const part of ['summary_large_image','/battle/assets/arena/duel.jpg','index-tree-lock-v16.js','pvp-lobby.css'])
 assert.ok(arenaPage.includes(part));
for(const part of ['challenge.jpg','duel.jpg','logo.webp','forest.webp','guardian.webp','challenger.webp','Bangers.ttf'])
 assert.ok(readFileSync(new URL('arena/'+part,assets)).length>1024);
for(const file of ['arcade-result-share-builder.js','garden-bot-social-card.js'])
 execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync(new URL(file,assets)),stdio:['pipe','ignore','inherit']});
console.log('PvP poster, captions and free practice links verified.');

// Exercise only synthetic clipboard implementations on the official production builder.
const {copyPoster}=await import(new URL('pvp-lobby.mjs',assets));
class MockPosterItem{
 constructor(values){this.values=values}
}
const pngFixture=async()=>new Blob(['fixture'],{type:'image/png'});
let posterType;
assert.equal(await copyPoster({write:async ([item])=>{
 posterType=(await item.values['image/png']).type;
}},MockPosterItem,pngFixture),'copied');
assert.equal(posterType,'image/png');
assert.equal(await copyPoster(undefined,MockPosterItem,pngFixture),'unsupported');
assert.equal(await copyPoster({write:async()=>{throw Error('Permission denied')}},MockPosterItem,pngFixture),'blocked');
assert.equal(await copyPoster({write:async()=>{}},class extends MockPosterItem{static supports(){return false}},pngFixture),'unsupported');
console.log('Poster copy and browser permission fallback checks passed.');

// Official NFTree.net builder only. Queue reads below use synthetic objects.
const {verifyQuickQueue,acceptSnapshot}=await import(new URL('pvp-lobby.mjs',assets));
const snapshotFixture={...sample(slot),version:'1150959981'};
const expectedSnapshot={...live,version:snapshotFixture.version};
const readTrace=[];
const primaryDown=async()=>{readTrace.push('primary');throw Error('offline')};
const backupUp=async id=>{assert.equal(id,quick);readTrace.push('backup');return snapshotFixture};
const readOptions={queueId:quick,read:primaryDown,backup:backupUp,onRetry:()=>readTrace.push('retry')};
assert.deepEqual(await verifyQuickQueue(readOptions),expectedSnapshot);
assert.deepEqual(readTrace,['primary','retry','backup']);
readTrace.length=0;
assert.deepEqual(await verifyQuickQueue({...readOptions,read:async()=>snapshotFixture}),expectedSnapshot);
assert.deepEqual(readTrace,[]);
let stalledAborted=false;
const stalledRead=(_,signal)=>new Promise(()=>signal.addEventListener('abort',()=>{stalledAborted=true}));
assert.deepEqual(await verifyQuickQueue({...readOptions,read:stalledRead,timeout:10}),expectedSnapshot);
assert.ok(stalledAborted);
assert.deepEqual(readTrace,['retry','backup']);
readTrace.length=0;
await assert.rejects(verifyQuickQueue({...readOptions,backup:primaryDown}));
assert.deepEqual(readTrace,['primary','retry','primary','primary']);
readTrace.length=0;
let firstAttempt=true;
assert.deepEqual(await verifyQuickQueue({...readOptions,read:async()=>{
 if(firstAttempt){firstAttempt=false;return null}
 return snapshotFixture;
},backup:primaryDown}),expectedSnapshot);
assert.deepEqual(readTrace,['retry','primary']);
readTrace.length=0;
for(const invalidSnapshot of [{version:'bad'},{objectId:'other'},{previousTransaction:null},
 sample(slot,75),sample({...slot,entry_fee_snapshot:1}),sample([slot,slot])]){
 await assert.rejects(verifyQuickQueue({...readOptions,read:async()=>({...snapshotFixture,...invalidSnapshot})}));
}
assert.deepEqual(readTrace,[]);
const stopRead=new AbortController();
const interruptedRead=verifyQuickQueue({...readOptions,read:stalledRead,signal:stopRead.signal});
stopRead.abort();
await assert.rejects(interruptedRead);
assert.deepEqual(readTrace,[]);
assert.throws(()=>acceptSnapshot(expectedSnapshot,{...expectedSnapshot,version:'999999999'}));
assert.throws(()=>acceptSnapshot(expectedSnapshot,{...expectedSnapshot,player:null}));
assert.equal(acceptSnapshot(expectedSnapshot,expectedSnapshot),expectedSnapshot);
assert.equal(acceptSnapshot(expectedSnapshot,{...expectedSnapshot,player:null,version:'1150959982'}).player,null);
for(const clientName of ['index-tree-lock-v16.js','garden-bot-same-origin-preview.js','pvp-mobile-preview.js']){
 const builtClient=readFileSync(new URL(clientName,assets),'utf8');
 assert.ok(builtClient.includes('St&&!Ye&&!K?a.jsx("p",{className:"gp-previous-result"'));
 assert.ok(builtClient.includes('Previous PvP match · Finished"}):a.jsx(kY,'));
 assert.ok(builtClient.includes('liveStatus:A1,statusTone:P1'));
}
const backupModule=await import('../netlify/functions/garden-quick-queue.mjs');
const rejectedMethod=await backupModule.default(new Request('https://nftree.net/.netlify/functions/garden-quick-queue',{method:'POST'}));
assert.equal(rejectedMethod.status,405);
assert.equal(rejectedMethod.headers.get('cache-control'),'no-store');
console.log('Queue timeout, failover, cancellation, stale state and terminal match checks passed.');

// Synthetic PvP events only. No wallet, HTTP, queue access or Telegram client.
{
  const {DatabaseSync}=await import('node:sqlite');
  const {updateType,candidate,makePoller,confirm,poster}=await import('./pvp-announcements.mjs');
  const db=new DatabaseSync(':memory:');
  let time=1800000000000;
  const addr=n=>'0x'+n.repeat(64);
  const p=addr('a'),q=addr('b'),id=addr('c'),queueId=addr('d');
  const queues=[{queueId,targetGrowth:50}];
  const routes=[{chatId:'-1001',messageThreadId:115319,label:'topic'},{chatId:'-1002',label:'channel'}];
  const node=(changes={})=>({timestamp:new Date(time).toISOString(),transaction:{digest:'A'.repeat(43),effects:{status:'SUCCESS'}},
    contents:{type:{repr:updateType},json:{battle_id:id,player1:p,player2:q,player1_growth:'0',player2_growth:'0',
    target_growth:'50',winner:null,...changes}}});
  const parse=n=>candidate(n,queues,time-900000,time);
  const start=node();
  assert.equal(parse(start).phase,'accepted');
  for(const changes of [{winner:addr('f')},{player2:p},{player2_growth:1},{winner:{vec:[q,p]}},{target_growth:75},{player1:'<script>'}]){
    assert.equal(parse(node(changes)),undefined);
  }
  assert.equal(parse({...start,transaction:{effects:{status:'FAILURE'}}}),undefined);
  assert.equal(parse({...start,timestamp:new Date(time-121000).toISOString()}),undefined);
  assert.equal(parse({...start,contents:{...start.contents,type:{repr:'RankedBotBattleV2Update'}}}),undefined);
  const tx=(fn='join_queue_v3_with_fifth_move')=>({kind:{programmableTransaction:{
    inputs:[{kind:'SHARED',objectId:queueId}],commands:[{moveCall:{module:'matchmaking',function:fn,arguments:[{kind:'INPUT',input:0}]}}]}}});
  let fields={player1:p,player2:q,target_growth:50,winner_payout:'5000000000',winner:null,finished:false};
  const getObject=async()=>({data:{objectId:id,type:'package::battle::PvpBattleV3',content:{fields}}});
  for(const fn of ['cancel_queue_v3','reroll','play_move_v3']){
    assert.equal(await confirm(parse(start),queues,async()=>tx(fn),getObject),undefined);
  }
  const resolve=async a=>a===q?'champion.sui':'<b>spoof</b>';
  const accepted=await confirm(parse(start),queues,async()=>tx('join_queue_v3_from_kiosk'),getObject);
  const card=await poster(accepted,resolve);
  assert.ok(card.text.includes('5 SUI')&&!card.text.includes('spoof'));
  const sent=[];
  let nodes=[],reject=true;
  const opts={db,queues,routes,resolve,getObject,now:()=>time,getTx:async()=>tx(),
    page:async()=>({nodes,pageInfo:{hasPreviousPage:false}}),
    send:async msg=>{
      sent.push(msg);
      if(reject&&msg.label==='channel'){reject=false;throw Object.assign(Error('synthetic refusal'),{retry:60})}
      return {messageId:String(sent.length)};
    }};
  const poll=makePoller(opts);
  await poll();
  assert.equal(sent.length,0);
  nodes=[start,start];
  await Promise.all([poll(),poll()]);
  assert.deepEqual(sent.map(m=>m.messageThreadId),[115319,undefined]);
  await poll();
  assert.equal(sent.length,2);
  time+=61000;
  await makePoller(opts)();
  assert.deepEqual(sent.map(m=>m.label),['topic','channel','channel']);
  // A forfeit can leave the confirmed winner behind on Growth.
  const end=node({winner:{vec:[q]},player1_growth:'27',player2_growth:'11'});
  nodes.push(end);
  await poll();
  assert.equal(sent.length,3);
  fields={...fields,winner:q,finished:true,p1_growth:27,p2_growth:11};
  await poll();
  await makePoller(opts)();
  assert.equal(sent.length,5);
  assert.ok(sent[3].text.includes('champion.sui wins 5 SUI')&&sent[3].text.includes('27')&&sent[3].text.includes('11'));
  assert.deepEqual(sent.slice(3).map(m=>m.label),['topic','channel']);
  assert.equal(await confirm(parse(start),queues,opts.getTx,getObject),undefined);
  for(const [i,msg] of sent.entries()){
    const file='arena/'+(i<3?'accepted':'victory')+'.jpg';
    assert.equal(msg.photo,'https://nftree.net/battle/assets/'+file);
    assert.equal(readFileSync(new URL(file,assets)).readUInt16BE(0),0xffd8);
    assert.ok(msg.text.endsWith('https://nftree.net/battle/'));
    assert.deepEqual(msg.replyMarkup.inline_keyboard[0].map(b=>b.url),['https://nftree.net/battle/pvp','https://nftree.net/battle/']);
  }
  const {rerollPackage,treeType}=await import('./pvp-announcements.mjs');
  const turn=(wallet,digest)=>({...node({p1_reroll_used:true,p2_reroll_used:wallet===q,player1_growth:17,
    player1_moves:['PRIVATE_HAND']}),sender:{address:wallet},transaction:{digest,effects:{status:'SUCCESS'}}});
  const paid=(sender,overrides={})=>({sender,kind:{programmableTransaction:{
    inputs:[{kind:'SHARED',objectId:id}],commands:[{moveCall:{package:rerollPackage,module:'battle',
      function:'reroll_pvp_v3_moves',typeArguments:[treeType],arguments:[{kind:'INPUT',input:0}],...overrides}}]}}});
  const first=turn(p,'B'.repeat(43)),second=turn(q,'C'.repeat(43));
  for(const change of [{package:addr('0')},{typeArguments:['0x2::sui::SUI']},{function:'reroll_ranked_bot_v2_moves_free'},
    {function:'play_move_v3'},{arguments:[]}]){
    assert.equal(await confirm(parse(first),queues,async()=>paid(p,change),getObject),undefined);
  }
  assert.equal(await confirm(parse(first),queues,async()=>paid(q),getObject),undefined);
  nodes=[first,first,second];
  const rolls={...opts,getTx:async digest=>paid(digest.startsWith('B')?p:q)};
  await makePoller(rolls)();
  await makePoller(rolls)();
  assert.equal(sent.length,9);
  assert.deepEqual(sent.slice(5).map(m=>m.label),['topic','channel','topic','channel']);
  assert.ok(sent[7].text.includes('champion.sui used TREE'));
  for(const msg of sent.slice(5)){
    assert.equal(msg.photo,'https://nftree.net/battle/assets/arena/reroll.jpg');
    assert.equal(readFileSync(new URL('arena/reroll.jpg',assets)).readUInt16BE(0),0xffd8);
    assert.ok(!msg.text.includes('PRIVATE_HAND')&&msg.text.endsWith('https://nftree.net/battle/'));
    assert.equal(msg.replyMarkup.inline_keyboard[0][1].text,'🌱 Free Practice');
  }
  db.close();
  console.log('PvP announcement fixtures passed without sending messages.');
}

// Paid reroll. Import the actual release artifact, using only synthetic coins.
{
  const {selectCoins,prepareReroll}=await import(new URL('tree-reroll-v3.js',assets));
  assert.equal(typeof prepareReroll,'function');
  const coin=(d,balance)=>({objectId:'0x'+d.repeat(64),balance});
  const first=coin('1','8000000000'),second=coin('2','12000000000');
  const cost=20000000000n;
  const client={listCoins:async ({cursor,coinType})=>{
    assert.equal(coinType,(await import('./pvp-announcements.mjs')).treeType);
    return cursor?{objects:[second],hasNextPage:false}:{objects:[first],hasNextPage:true,cursor:'next'};
  }};
  assert.deepEqual(await selectCoins(client,'owner',cost),[first.objectId,second.objectId]);
  assert.deepEqual(await selectCoins(client,'owner',cost+1n),[]);
  await assert.rejects(selectCoins({listCoins:async()=>({objects:[first,first]})},'owner',cost),/Incomplete/);
  await assert.rejects(selectCoins({listCoins:async()=>{throw Error('offline')}},'owner',cost),/offline/);
  for(const file of ['index-tree-lock-v16.js','garden-bot-same-origin-preview.js','pvp-mobile-preview.js']){
    const js=readFileSync(new URL(file,assets),'utf8');
    const action=js.slice(js.indexOf('rerollBusy=p.useRef(false)'),js.indexOf('terminalRef=p.useRef(null)'));
    assert.ok(action.includes('finally{rerollBusy.current=false}'));
    assert.ok(action.includes('j!==we')&&action.includes('verify:lK'));
    assert.ok(action.includes('import("./tree-reroll-v3.js")'));
    assert.ok(!/await IK\(|dryRunTransactionBlock/.test(action));
    assert.equal(action.split('await rc(').length,2);
    assert.ok(action.indexOf('await prepareReroll(')<action.indexOf('await rc('));
  }
  console.log('Paid reroll coin and wallet guards passed without submitting transactions.');
}
{
  const {setRerollWindow}=await import(new URL('tree-reroll-v3.js',assets));
  const {Transaction}=await import('@mysten/sui/transactions');
  const chainIdentifier='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
  const client={getChainIdentifier:async()=>({chainIdentifier}),
    getCurrentSystemState:async()=>({systemState:{epoch:'1346'}})};
  const tx=new Transaction();
  await setRerollWindow(tx,client);
  const exp=tx.getData().expiration.ValidDuring;
  assert.deepEqual([exp.minEpoch,exp.maxEpoch,exp.chain],['1346','1347',chainIdentifier]);
  assert.ok(Number.isInteger(exp.nonce)&&exp.nonce>=0&&exp.nonce<=4294967295);
  await assert.rejects(setRerollWindow(tx,{...client,getChainIdentifier:async()=>({chainIdentifier:'other'})}),/mainnet/);
  const source=readFileSync(new URL('../src/garden-reroll.js',import.meta.url),'utf8');
  assert.match(source,/await setRerollWindow\(tx, client, signal\);\s*const bytes = await tx.build/);
  console.log('Reroll mainnet and expiration checks passed.');
}
{
 const {receiptStatus,treeAmount,remaining}=await import(new URL('tree-lock-status.mjs',assets));
 const wallet='0x'+'a'.repeat(64),now=1800000000000;
 const lock=(digit,at)=>({objectId:'0x'+digit.repeat(64),amountRaw:'1000000000000',unlockAtMs:String(at)});
 const evidence={positionCount:2,locks:[lock('b',now+86400000),lock('c',now)]};
 const src={source:'tree-lock',underlyingTreeRaw:'2000000000000',status:'qualified-data',evidence};
 const data={wallet,sources:[src]};
 const r=receiptStatus(data,wallet,now);
 assert.equal(treeAmount(r.ready),'1,000,000');
 assert.equal(treeAmount(r.held),'1,000,000');
 assert.equal(remaining(r.next,now),'1d 0h left');
 assert.equal(remaining(now,now),'Ready to reclaim');
 assert.equal(remaining(now+500,now),'1m left');
 assert.equal(receiptStatus(data,'0x'+'d'.repeat(64),now),null);
 assert.equal(receiptStatus({...data,sources:[]},wallet,now),null);
 assert.equal(receiptStatus({...data,sources:[{...src,status:'unavailable'}]},wallet,now),null);
 assert.equal(receiptStatus(data,wallet,now+86400000).ready,2000000000000n);
 evidence.locks[1]=evidence.locks[0];
 assert.equal(receiptStatus(data,wallet,now),null);
 const empty={...src,status:'verified-zero',underlyingTreeRaw:'0',evidence:{locks:[],positionCount:0}};
 assert.equal(receiptStatus({wallet,sources:[empty]},wallet,now).held,0n);
 console.log('TREE lock display, maturity and wallet isolation checks passed.');
}
{
 const {checkGuards}=await import('./check-lock-guards.mjs');
 const sdk=await import(new URL('tree-reroll-v3.js',assets));
 for(const name of ['SuiGraphQLClient','Transaction','setRerollWindow'])assert.equal(typeof sdk[name],'function');
 console.log(checkGuards(await import(new URL('tree-lock-actions.mjs',assets))));
}
