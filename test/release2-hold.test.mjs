import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {attribution} from '../marketplace/shop-terms.mjs';
import {allocation,poolPrice} from '../public/marketplace/allocation.js';
import {suiLinkSeed} from '../public/marketplace/protocol.js';
import {previewRelease} from '../public/marketplace/preview-release.js';
import {checkoutContext} from '../src/checkout-context.js';
import {preparePurchase} from '../src/shop-purchase.js';
import disabled from '../marketplace/r2a-runtime.mjs';
import {productionPool} from '../marketplace/r2a-connections.mjs';
const buyer='0x'+'a'.repeat(64),affiliate='0x'+'b'.repeat(64);
const invite=w=>createHash('sha256').update(suiLinkSeed(w)).digest('hex');
const none={member:null,legacy:null,pending:null};
test('Release 2 stays closed with no storefront service credentials or signing export',async()=>{
 assert.equal(previewRelease,null);
 assert.equal((await disabled()).status,403);
 await assert.rejects(preparePurchase(buyer,{},null));
 for(const role of ['gateway','worker','report'])assert.throws(()=>productionPool(role,{}));
 const wallet=readFileSync(new URL('../src/wallet-mint.js',import.meta.url),'utf8');
 assert.doesNotMatch(wallet.split('window.NFTreeWalletMint = {').at(-1),/signCheckoutLogin/);
});
test('Only original pool and official checkout accept referral context',()=>{
 const panel={shopping:{},checkoutInvite:()=>invite(affiliate)};
 for(const source of ['official','original-pool'])
  assert.equal(checkoutContext(panel,buyer,'sui:mainnet',source).invite,invite(affiliate));
 for(const source of ['external','tradeport','community','resale'])
  assert.throws(()=>checkoutContext(panel,buyer,'sui:mainnet',source));
});
test('25 SUI referral earns 1 SUI only for eligible recipients',async()=>{
 assert.equal(poolPrice,'25000000000');
 for(const w of [affiliate,buyer,null]){
  const result=await attribution(buyer,w&&invite(w),none,async()=>w);
  assert.equal(result.recipient,w===affiliate?affiliate:null);
  assert.equal(allocation(poolPrice,result.recipient!==null).referral,w===affiliate?'1000000000':'0');
 }
 await assert.rejects(attribution(buyer,invite(affiliate),none,async()=>buyer));
});
test('Existing binding wins and pending or contradictory evidence blocks attribution',async()=>{
 const member={buyer,recipient:affiliate,root:buyer};
 assert.equal((await attribution(buyer,invite(buyer),{...none,member})).recipient,affiliate);
 await assert.rejects(attribution(buyer,null,{...none,pending:true}));
 await assert.rejects(attribution(buyer,null,{...none,member,legacy:{...member,root:'0x'+'c'.repeat(64)}}));
});
