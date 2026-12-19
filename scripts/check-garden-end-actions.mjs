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
