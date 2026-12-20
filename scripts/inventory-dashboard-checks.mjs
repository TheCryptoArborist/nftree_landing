import { pilotReport, clearMarks } from '../public/marketplace/admin/pilot.js';
import { hasAdmin, requestAccounts, watchAccounts, signReview } from '../public/marketplace/admin/session.js';
import { linkedListing } from '../marketplace/listing-custody.mjs';
// Synthetic verification, gated to the official NFTree.net production build.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { admin, inventory, priceMist, sui, tradePortPlan, checkSnapshot, copyBatch } from '../public/marketplace/admin/model.js';
import { allocation } from '../public/marketplace/allocation.js';
import { NFTREE_TYPE } from '../netlify/functions/grove-core.mjs';
import handler from '../netlify/functions/nftree-inventory-review.mjs';
import review from '../marketplace/admin-review.mjs';

const env = process.env;
const git = (...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const subject = git('log','-1','--format=%s');
const buyerReview = subject === 'Add payment-disabled NFTree buyer checkout review' ||
  subject === 'Keep NFTree payout verification visible across wallet switches';
if (!buyerReview && subject !== 'Add read-only TradePort pilot batch review') process.exit(0);
if (env.NETLIFY !== 'true' || env.CONTEXT !== 'production' || env.BRANCH !== 'main' ||
    env.SITE_ID !== '4d62f7a3-d5c0-4808-a01e-d00b6e232d88' ||
    env.URL?.replace(/\/$/,'') !== 'https://nftree.net') throw Error('NFTree.net production builder required');
assert.equal(git('rev-parse','HEAD'),env.COMMIT_REF);

const id = '0x'+'a'.repeat(64);
const item = {nftree:true,type:NFTREE_TYPE,id,number:'42'};
const grove = {owner:admin,warnings:[],items:[item]};
const listing = {listingId:"test-listing",listedAt:"2026-01-01T00:00:00Z",nftObjectId:id,nftreeNumber:42,owner:admin,priceMist:'25000000000'};
const load = (g=grove,listings=[],status='wallet')=>inventory([[id,42,status]],g,{listings});
const request = (origin,time)=>handler(new Request('https://nftree.net/.netlify/functions/nftree-inventory-review',{
  method:'POST',headers:{origin,'content-type':'application/json'},
  body:JSON.stringify({time,nonce:'0'.repeat(32),signature:'invalid'}),
}));
const html = readFileSync('public/marketplace/admin/index.html','utf8');
const home = readFileSync('public/index.html','utf8');
const links = page => [...page.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)[0].matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
const pin = {listing:listing.listingId,listedAt:listing.listedAt,kiosk:'test-kiosk',ask:listing.priceMist};
const held = {...item,kiosk:pin.kiosk,listed:true,market:{id,status:'restricted',currency:'SUI',priceMist:pin.ask}};
const external = (offer={},custody={},reference={},n=42)=>inventory([[id,n,'external',{...pin,...reference}]],
  {...grove,items:[{...held,number:String(n),...custody}]},{listings:[{...listing,nftreeNumber:n,...offer}]});
const snapshot = {collectionId:'c9e46101-b0d0-4251-8731-212792288300',source:'tradeport-graphql',
  count:1,listings:[listing],complete:true,ambiguous:false,fetchedAt:new Date(0).toISOString()};
const directPin = {...pin,kiosk:null,wrapper:'field',object:'listing',parent:'market'};
const directRow = [id,305,'external',directPin];
const direct = (sale={},wrapper={},nft={})=>linkedListing(directRow,new Map([
  [id,{objectId:id,owner:{ObjectOwner:'field'},type:NFTREE_TYPE,json:{id,number:'305'},...nft}],
  ['field',{objectId:'field',owner:{ObjectOwner:'listing'},
    type:'0x2::dynamic_field::Field<0x2::dynamic_object_field::Wrapper<0x2::object::ID>,0x2::object::ID>',
    json:{id:'field',name:{name:id},value:id},...wrapper}],
  ['listing',{objectId:'listing',owner:{ObjectOwner:'market'},
    type:'0xff2251ea99230ed1cbe3a347a209352711c6723fcdcd9286e16636e65bb55cab::tradeport_listings::SimpleListing<'+NFTREE_TYPE+'>',
    json:{id:'listing',nft_id:id,seller:admin,price:pin.ask,maybe_seller_kiosk_id:null,...sale}}]
]));
const directScan = verifiedListings=>inventory([directRow],{...grove,items:[],verifiedListings},
  {listings:[{...listing,nftreeNumber:305}]});
const personal = {address:id,chains:['sui:mainnet']};
const project = {...personal,address:admin};
function walletFixture(shared) {
  const wallet = {accounts:shared,features:{
    'standard:connect':{connect:async()=>{wallet.accounts=[personal,project];}},
    'standard:disconnect':{disconnect:()=>assert.fail('Unexpected site disconnect')},
    'standard:events':{on:(_,fn)=>{wallet.changed=fn;return ()=>{wallet.changed=null;};}},
    'sui:signPersonalMessage':{signPersonalMessage:async({account})=>{
      assert.equal(account,project);
      return {signature:'fixture'};
    }},
  }};
  return wallet;
}
const marked = {source:'TradePort',review:true,ask:pin.ask,price:'42000000000',
  listing:pin.listing,kiosk:pin.kiosk,listedAt:pin.listedAt};
const pilot = (draft={},offer={},options={})=>pilotReport([[id,42,'external',pin]],
  {...grove,items:[held],fetchedAt:snapshot.fetchedAt},
  {...snapshot,listings:[{...listing,...offer}],...options},{[id]:{...marked,...draft}},0);
const checks = {
  'Pilot preserves separate asks and no approval':()=>{
    const result=pilot();
    assert.equal(result.totals.tradePort,pin.ask);
    assert.equal(result.totals.proposed,marked.price);
    assert.equal(result.approved,false);
    assert.equal(result.items[0].approved,false);
  },
  'Pilot exact payout scenarios':()=>{
    const {totals}=pilot();
    assert.equal(totals.withReferral.referral,'1680000000');
    assert.equal(totals.direct.referral,'0');
    assert.equal(totals.withReferral.project,'4620000000');
    assert.equal(totals.direct.project,'6300000000');
  },
  'Direct listing pilot custody':()=>{
    const result=pilotReport([directRow],{...grove,items:[],verifiedListings:[{id,object:'listing'}],
      fetchedAt:snapshot.fetchedAt},{...snapshot,listings:[{...listing,nftreeNumber:305}]},
      {[id]:{...marked,kiosk:null,listingObject:'listing'}},0);
    assert.equal(result.items[0].container,'listing');
  },
  'Pilot excludes unmarked and non-TradePort drafts':()=>{
    assert.throws(()=>pilot({review:false}));
    assert.throws(()=>pilot({source:'Wallet'}));
  },
  'Pilot rejects outdated custody and price':()=>{
    for (const d of [{kiosk:'other'},{ask:'200'},{listing:'old'},{listedAt:'old'}]) assert.throws(()=>pilot(d));
  },
  'Pilot rejects changed seller and listing':()=>{
    assert.throws(()=>pilot({},{owner:id}));
    assert.throws(()=>pilot({},{listingId:'new'}));
  },
  'Pilot rejects fractional payout':()=>assert.throws(()=>pilot({price:'201'})),
  'Pilot rejects incomplete snapshot':()=>assert.throws(()=>pilot({},{},{complete:false})),
  'Missing marked item blocks whole pilot':()=>assert.throws(()=>pilotReport([[id,42,'external',pin]],
    {...grove,items:[held],fetchedAt:snapshot.fetchedAt},snapshot,{[id]:marked,[admin]:marked},0),/Recheck/),
  'Clearing pilot retains prices and unrelated flags':()=>{
    const next=clearMarks({[id]:marked,[admin]:{...marked,source:'Wallet'}});
    assert.equal(next[id].price,marked.price);
    assert.equal(next[id].review,false);
    assert.equal(next[admin].review,true);
    assert.equal(marked.review,true);
  },
  'Admin sign-in never uses the homepage session or site disconnect':()=>{
    for (const file of ['admin.js','session.js']) assert.doesNotMatch(
      readFileSync('public/marketplace/admin/'+file,'utf8'),
      /nftreeConnectedWallet|NFTreeWalletMint|standard:disconnect|disconnectWallet|restoreWalletConnection/);
  },
  'Personal account first still signs with project account':async()=>{
    const wallet=walletFixture([personal,project]);
    wallet.features['standard:connect'].connect=()=>assert.fail('Unnecessary reconnect');
    await requestAccounts(wallet);
    assert.equal(await signReview(wallet,0,'fixture'),'fixture');
    assert.equal(wallet.accounts[0],personal);
  },
  'Personal account alone cannot sign admin proof':async()=>{
    await assert.rejects(signReview(walletFixture([personal]),0,'fixture'),/unavailable/);
  },
  'Admin can be added while personal account stays available':async()=>{
    const wallet=walletFixture([personal]);
    assert.deepEqual(await requestAccounts(wallet),[personal,project]);
  },
  'Other networks are ignored':()=>assert.equal(hasAdmin(walletFixture([{...project,chains:['sui:testnet']}])),false),
  'Account changes track admin access independently of order':()=>{
    const wallet=walletFixture([project]),events=[];
    const stop=watchAccounts(wallet,ok=>events.push(ok));
    wallet.changed({accounts:[personal,project]});
    wallet.changed({accounts:[personal]});
    stop();
    assert.deepEqual(events,[true,false]);
    assert.equal(wallet.changed,null);
  },
  'Revocation while signing invalidates the proof':async()=>{
    const wallet=walletFixture([project]);
    wallet.features['sui:signPersonalMessage'].signPersonalMessage=async()=>{
      wallet.accounts=[personal]; return {signature:'fixture'};
    };
    await assert.rejects(signReview(wallet,0,'fixture'),/changed/);
  },
  'Direct listing ownership path':()=>assert.equal(direct(),true),
  'Wrong seller blocked':()=>assert.ok(!direct({seller:id})),
  'Wrong price blocked':()=>assert.ok(!direct({price:'200'})),
  'Wrong NFT blocked':()=>assert.ok(!direct({nft_id:admin})),
  'Wrong field parent blocked':()=>assert.ok(!direct({},{owner:{ObjectOwner:'other'}})),
  'Wrong collection blocked':()=>assert.ok(!direct({},{},{type:'other'})),
  'Unverified direct custody locked':()=>assert.ok(directScan([])[0].locked),
  'Verified direct selection and draft':()=>{
    const rows=directScan([{id,object:'listing'}]);
    assert.equal(rows[0].locked,false);
    const plan=tradePortPlan(rows,{});
    assert.equal(copyBatch(plan,rows,{})[id].listingObject,'listing');
    assert.throws(()=>copyBatch(plan,directScan([]),{}));
  },
  'Copy preserves exact ask without approval':()=>{
    const fresh = external();
    const plan = tradePortPlan(fresh,{});
    assert.equal(plan.total,pin.ask);
    const saved = copyBatch(plan,fresh,{})[id];
    assert.equal(saved.price,pin.ask);
    assert.equal(saved.review,false);
    assert.equal(saved.listing,pin.listing);
  },
  'Preserve custom drafts':()=>assert.equal(tradePortPlan(external(),{[id]:{price:'200'}}).existing,1),
  'Changed listing identity blocked':()=>assert.ok(external({listingId:'replacement'})[0].locked),
  'Changed listing date blocked':()=>assert.ok(external({listedAt:'new'})[0].locked),
  'Changed ask blocked':()=>assert.ok(external({priceMist:'400'})[0].locked),
  'Different kiosk blocked':()=>assert.ok(external({},{kiosk:'other'})[0].locked),
  'No listing object admission':()=>assert.ok(external({},{},{kiosk:null})[0].locked),
  'Replacement review held':()=>assert.ok(external({},{},{},1002)[0].locked),
  'Duplicate listing ID rejected':()=>assert.throws(()=>load(grove,[listing,listing])),
  'Missing TradePort row held':()=>assert.ok(load(grove,[],'external')[0].locked),
  'No partial batch on custody change':()=>{
    const unchanged={...external()[0],id:'another',listing:'another-listing'};
    const before={};
    const plan=tradePortPlan([unchanged,...external()],before);
    assert.throws(()=>copyBatch(plan,[unchanged,...external({},{listed:false})],before));
    assert.deepEqual(before,{});
  },
  'Incomplete ambiguous and stale feeds blocked':()=>{
    checkSnapshot(snapshot,snapshot,0);
    for (const change of [{complete:false},{ambiguous:true},{count:2},{source:'other'}])
      assert.throws(()=>checkSnapshot(snapshot,{...snapshot,...change},0));
    assert.throws(()=>checkSnapshot(snapshot,snapshot,180001));
  },
  'Home and all primary links present':()=>assert.deepEqual(links(html),['/',...links(home)]),
  'Admin views start hidden and inert':()=>{
    assert.match(html,/id="adminBar" hidden inert>/);
    assert.deepEqual([...html.matchAll(/data-view="([^"]*)" data-source="([^"]*)"/g)].map(m=>m[1]||m[2]),
      ['','Wallet','TradePort','Unpriced','Draft','For review','Locked']);
  },
  'Workspace hidden and locked on first load':()=>{
    assert.ok(html.includes('<div id="workspace" hidden inert data-locked>'));
    assert.ok(html.includes('<div id="items"></div>'));
    assert.ok(html.includes('<strong id="counts"></strong>'));
    assert.ok(html.includes('<section id="tradePlan" class="panel" hidden>'));
  },
  'Compact wallet strip and collapsed help':()=>{
    const bar = html.slice(html.indexOf('<div class="topline">'),html.indexOf('<p role="status" id="status">'));
    assert.ok(bar.includes('id="gate"'));
    assert.ok(bar.includes('<details id="walletHelp">'));
    assert.ok(!bar.includes('<h2>'));
  },
  'Separate account picker and verification initially disabled':()=>{
    for (const id of ['wallet','account','connect','open']) assert.ok(html.includes('id="'+id+'" disabled'));
  },
  'Exact decimal conversion':()=>assert.equal(sui(priceMist('25.0000002')),'25.0000002'),
  'Invalid or inexact prices':()=>{for (const x of ['0','1e2','-1','0.000000001','25.0000000001','18446744074']) assert.throws(()=>priceMist(x));},
  'Referred split':()=>assert.equal(allocation(priceMist('25'),true).referral,'1000000000'),
  'Direct split':()=>assert.equal(allocation(priceMist('25'),false).project,'3750000000'),
  'Prior sale excluded':()=>assert.equal(review.find(x=>x[1]===221)?.[2],'sold'),
  'Review IDs unique':()=>assert.equal(new Set(review.map(x=>x[0])).size,review.length),
  'Wallet draft':()=>assert.equal(load()[0].locked,false),
  'Hold protected':()=>assert.equal(load(grove,[],'hold')[0].locked,true),
  'Unreviewed protected':()=>assert.equal(inventory([],grove,{listings:[]})[0].locked,true),
  'Other owner excluded':()=>assert.equal(load({...grove,items:[]},[{...listing,owner:id}]).length,0),
  'Wrong collection excluded':()=>assert.equal(load({...grove,items:[{...item,type:'fake'}]}).length,0),
  'Duplicate custody conflict':()=>assert.equal(load(grove,[listing])[0].locked,true),
  'Kiosk and TradePort merged':()=>assert.deepEqual(load({...grove,items:[{...item,kiosk:id}]},[listing],'external').map(x=>x.source),['TradePort']),
  'Incomplete scan blocked':()=>assert.throws(()=>load({...grove,warnings:['partial']})),
  'Foreign origin denied':async()=>assert.equal((await request('null',Date.now())).status,403),
  'Expired proof denied':async()=>assert.equal((await request('https://nftree.net',0)).status,403),
  'Invalid signature denied':async()=>assert.equal((await request('https://nftree.net',Date.now())).status,403),
};
for (const [name,check] of Object.entries(checks)) {
  await check();
  console.log('PASS',name);
}
assert.equal(Object.keys(checks).length,59);

if (buyerReview) {
  execFileSync(process.execPath,['--check','public/marketplace/market.js']);
  const { checkBuyerReview } = await import('./buyer-review-checks.mjs');
  await checkBuyerReview();
}
if (subject === 'Keep NFTree payout verification visible across wallet switches') {
  await import('./payout-switch-checks.mjs');
}
