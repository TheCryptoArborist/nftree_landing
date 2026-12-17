// Executed only by the NFTree.net production dashboard gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinations, projectAdmin } from '../public/marketplace/payout-proof.js';
assert.equal(process.env.URL?.replace(/\/$/,''),'https://nftree.net');
assert.equal(process.env.CONTEXT,'production');
const html=readFileSync('public/marketplace/payouts/index.html','utf8');
class Element {
  children=[];
  selectedIndex=0;
  replaceChildren(...items){this.children=items}
  prepend(item){this.children.unshift(item)}
  append(...items){this.children.push(...items)}
  get value(){return this.children[this.selectedIndex]?.value ?? ''}
}
globalThis.Option=class {constructor(text,value){Object.assign(this,{text,value})}};
const nodes=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
const handlers={};
const listen=(name,fn)=>{handlers[name]=fn};
globalThis.document={getElementById:id=>nodes[id],createElement:()=>new Element(),addEventListener:listen};
const account=address=>({address,chains:['sui:mainnet']});
let notify,signatures=0,posts=0,release;
const wallet={name:'Fixture',accounts:[],features:{
  'standard:events':{on:(_,fn)=>{notify=fn;return ()=>{notify=null}}},
  'standard:connect':{connect:async()=>{}},
  'sui:signPersonalMessage':{signPersonalMessage:()=>{signatures++;return new Promise(resolve=>{release=resolve})}}
}};
globalThis.location={origin:'https://nftree.net'};
globalThis.window={addEventListener:listen,NFTreeAdminRegistry:{get:()=>[wallet],on:()=>{}}};
window.top=window;
globalThis.fetch=async(_,request)=>{
  const fields=JSON.parse(request.body);
  posts++;
  return {ok:true,json:async()=>({...fields,nonce:'a'.repeat(64),expires:new Date(Date.now()+60000).toISOString()})};
};
const change=(...addresses)=>{
  wallet.accounts=addresses.map(account);
  notify({accounts:wallet.accounts});
};
await import('../public/marketplace/payouts/payouts.js');
const {sign,address}=nodes;
assert.doesNotMatch(html.match(/<button id="sign"[^>]*>/)[0],/hidden/);
assert.equal(sign.disabled,true);
console.log('PASS Visible sign action before wallet connection');
change('0x'+'f'.repeat(64));
assert.equal(sign.disabled,true);
for (const dest of destinations) {
  change(dest);
  assert.equal(address.textContent,dest);
  assert.equal(sign.disabled,false);
}
assert.equal(signatures,0);
console.log('PASS All four switches update without automatic signatures');
change();
assert.equal(sign.disabled,true);
wallet.accounts=[account(destinations[1])];
handlers.focus();
assert.equal(address.textContent,destinations[1]);
assert.equal(sign.disabled,false);
console.log('PASS Lock and silent reconnection on focus');
change(projectAdmin,destinations[2]);
assert.equal(sign.disabled,true);
nodes.account.selectedIndex=1;
nodes.account.onchange();
assert.match(sign.textContent,/view verification dates/);
nodes.account.selectedIndex=2;
nodes.account.onchange();
assert.equal(address.textContent,destinations[2]);
console.log('PASS Explicit account choice separates admin and payout');
const pending=sign.onclick();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(signatures,1);
change(destinations[3]);
release({signature:'discarded'});
await pending;
assert.equal(posts,1);
assert.equal(address.textContent,destinations[3]);
assert.equal(sign.disabled,false);
console.log('PASS Discard pending signature after switch');
