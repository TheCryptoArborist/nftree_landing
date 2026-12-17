// Called only after the existing production site and commit checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { catalogRows, checkReview, selection } from '../public/marketplace/checkout.js';
import { payouts, poolPrice } from '../public/marketplace/allocation.js';
import { SUI_NETWORK as network, suiLinkSeed } from '../public/marketplace/protocol.js';
import { catalog } from '../marketplace/checkout.mjs';

export async function checkBuyerReview() {
  const address = digit => '0x'+digit.repeat(64);
  const buyer = address('1'), recipient = address('2');
  const item = {id:address('3'),listing:address('4'),number:'42',revision:'0',fixed:true,price:poolPrice};
  const feed = {network,offers:[item],payments:false};
  const review = {...selection(item), market:address('5')};
  const challenge = {network,wallet:buyer,purpose:'review',review,nonce:'6'.repeat(64),
    expires:new Date(Date.now()+300000).toISOString()};
  const direct = {...review,buyer,nonce:challenge.nonce,expires:Date.now()+90000,
    recipient:null,code:null,until:null,legs:payouts(item.price,null)};
  const referred = {...direct,recipient,legs:payouts(item.price,recipient),
    code:createHash('sha256').update(suiLinkSeed(recipient)).digest('hex'),until:challenge.expires};
  const verify = (order,changes={},extra={})=>checkReview(item,buyer,{...challenge,...changes},
    {network,payments:false,order,...extra});
  const reject = changes=>assert.rejects(verify({...referred,...changes}));
  const checks = {
    'Empty approved catalog':async()=>assert.deepEqual(await catalog(null),[]),
    'Catalog review only':()=>assert.throws(()=>catalogRows({...feed,payments:true})),
    'Duplicate denied':()=>assert.throws(()=>catalogRows({...feed,offers:[item,item]})),
    'Individual price':()=>assert.equal(selection({...item,fixed:false,price:'42000000000'}).price,'42000000000'),
    'Inexact split':()=>assert.throws(()=>selection({...item,fixed:false,price:'201'})),
    'Direct split':async()=>assert.deepEqual((await verify(direct)).legs.map(x=>x.amount),
      ['20000000000','1250000000','1875000000','1875000000']),
    'Referral split':async()=>assert.deepEqual((await verify(referred)).legs.map(x=>x.amount),
      ['20000000000','1250000000','1000000000','1375000000','1375000000']),
    'Expired challenge':()=>assert.rejects(verify(direct,{expires:new Date(0).toISOString()})),
    'Wrong chain':()=>assert.rejects(verify(direct,{network:'sui:testnet'})),
    'Unexpected payment':()=>assert.rejects(verify(direct,{},{payments:true})),
    'Wrong buyer':()=>reject({buyer:address('7')}),
    'Changed revision':()=>reject({revision:'1'}),
    'Changed object':()=>reject({id:address('7')}),
    'Changed price':()=>reject({price:'42000000000'}),
    'Changed nonce':()=>reject({nonce:'7'.repeat(64)}),
    'Expired review':()=>reject({expires:Date.now()-1}),
    'Permanent referral':async()=>assert.equal((await verify({...referred,until:null,permanent:true})).recipient,recipient),
    'Inconsistent permanent terms':()=>reject({permanent:true}),
    'Short binding':()=>reject({until:new Date(Date.now()+1000).toISOString()}),
    'Bad referral code':()=>reject({code:'8'.repeat(64)}),
    'Self referral':()=>reject({recipient:buyer,legs:payouts(item.price,buyer),
      code:createHash('sha256').update(suiLinkSeed(buyer)).digest('hex')}),
    'Redirected treasury':()=>reject({legs:referred.legs.map(x=>x.leg===0?{...x,address:recipient}:x)}),
    'Missing payout':()=>reject({legs:referred.legs.slice(1)}),
    'False direct attribution':()=>assert.rejects(verify({...direct,code:referred.code})),
  };
  for (const [name,run] of Object.entries(checks)) {
    await run();
    console.log('PASS',name);
  }
}
