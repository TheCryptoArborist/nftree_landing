import { admin, message, inventory, priceMist, sui } from './model.js';
import { allocation } from '../allocation.js';

const $ = id => document.getElementById(id);
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
const api = () => window.NFTreeWalletMint;
const storageKey = 'nftree:inventory:v1:'+admin;
const selected = new Set();
const size = 16;
let busy = false;
let rows = [], drafts = {}, page = 0, epoch = 0, unsubscribe, review, stored, timer;
const status = text => { $('status').textContent = text; };
const feedback = text => { $('feedback').textContent = text; };
const chosen = () => rows.filter(x=>selected.has(x.id) && !x.locked);
const current = x => drafts[x.id]?.source === x.source && drafts[x.id]?.ask === x.ask;
const state = x => x.locked ? 'Locked' : !drafts[x.id] ? 'Unpriced' :
  current(x) && drafts[x.id].review ? 'For review' : 'Draft';

function readDrafts() {
  stored = localStorage.getItem(storageKey);
  const data = JSON.parse(stored ?? '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
  for (const [id,d] of Object.entries(data)) {
    if (!/^0x[a-f0-9]{64}$/.test(id) || typeof d.price !== 'string'
      || priceMist(sui(d.price)) !== d.price || typeof d.review !== 'boolean') throw Error();
  }
  drafts = data;
}

function lock() {
  epoch++;
  busy = false;
  clearTimeout(timer);
  unsubscribe?.();
  unsubscribe = review = stored = null;
  rows = [];
  drafts = {};
  selected.clear();
  $('workspace').hidden = $('lock').hidden = true;
  $('gate').hidden = false;
  $('open').disabled = false;
  for (const id of ['details','items','split','counts','stamp','selection','feedback','matches','position']) $(id).replaceChildren();
  for (const id of ['price','search','view','source']) $(id).value = '';
  status('Workspace locked.');
}
function detect() {
  if (busy || review) return;
  const names = api()?.availableWalletNames() || [];
  $('wallet').replaceChildren(...names.map(x=>new Option(x,x)));
  $('open').disabled = !names.length;
  if (!names.length) status('Open NFTree.net in your Sui wallet browser or enable your wallet extension.');
  else if (!review) status('');
}

async function get(url, options = {}) {
  const res = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),...options});
  if (!res.ok) throw Error();
  return res.json();
}

async function open() {
  if (busy || review) return;
  busy = true;
  const attempt = ++epoch;
  $('open').disabled = true;
  status('Connect the project wallet…');
  try {
    const connected = await api().connectWallet({walletName:$('wallet').value});
    if (attempt !== epoch) return;
    const account = {walletName:connected.walletName,accountAddress:admin};
    // Slush may share several accounts with the site. Sign only with the pinned admin.
    if (connected.account !== admin) {
      const match = await api().restoreWalletConnection(account);
      if (attempt !== epoch) return;
      if (!match.connected || match.account !== admin) {
        lock();
        status(connected.walletName+' returned '+connected.account.slice(0,8)+'…'+connected.account.slice(-6)+
          '. In your wallet, disconnect NFTree.net from connected apps. Reconnect and share only the admin account shown above.');
        return;
      }
    }
    unsubscribe = api().onConnectedWalletChange(account,state=>{
      if (!state.connected || state.account !== admin) lock();
    });
    const time = Date.now(), nonce = crypto.randomUUID().replaceAll('-','');
    status('Sign the read-only inventory message in your wallet.');
    const {signature} = await api().signReferralClaim({...account,message:message(time,nonce)});
    if (attempt !== epoch) return;
    const result = await get('/.netlify/functions/nftree-inventory-review',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({time,nonce,signature})
    });
    if (attempt !== epoch) return;
    review = result;
    timer = setTimeout(lock,30*60*1000);
    $('gate').hidden = true;
    $('lock').hidden = false;
    await refresh();
  } catch (err) {
    if (attempt !== epoch) return;
    lock();
    status('Verification failed or expired. Reconnect to try again.');
  }
}

async function refresh() {
  const attempt = epoch;
  selected.clear();
  $('workspace').hidden = true;
  status('Reading the project wallet, kiosks and TradePort…');
  try {
    const [grove,feed] = await Promise.all([get('/api/nftree-grove?owner='+admin),get('/api/nftree-listings')]);
    if (attempt !== epoch) return;
    rows = inventory(review,grove,feed);
    try { readDrafts(); }
    catch { lock(); status('Browser drafts could not be read. Nothing was overwritten. Check site storage.'); return; }
    $('stamp').textContent = 'Wallet scan '+new Date(grove.fetchedAt).toLocaleString()+' · TradePort '+new Date(feed.fetchedAt).toLocaleString()+' · Workspace locks after 30 minutes.';
    $('workspace').hidden = false;
    status('');
    reset();
  } catch {
    if (attempt !== epoch) return;
    lock();
    status('Inventory incomplete. Reconnect to retry. Existing drafts are unchanged.');
  }
}

function draw() {
  const q = $('search').value.trim().toLowerCase();
  const results = rows.filter(x=>(!$('view').value || state(x) === $('view').value)
    && (!$('source').value || x.source === $('source').value)
    && ('#'+x.number+' '+x.id+' '+x.rarity).toLowerCase().includes(q));
  const pages = Math.max(1,Math.ceil(results.length/size));
  page = Math.min(page,pages-1);
  const visible = results.slice(page*size,(page+1)*size);
  const active = rows.filter(x=>!x.locked && drafts[x.id]);
  const missing = Object.keys(drafts).length-active.length;
  $('counts').textContent = rows.length+' NFTrees · '+active.length+' drafts · '+active.filter(x=>state(x)==='For review').length+' for review'
    +(missing?' · '+missing+' unavailable drafts withheld':'');
  $('export').disabled = !active.length;
  $('position').textContent = (page+1)+' / '+pages;
  $('matches').textContent = results.length+' results';
  $('prev').disabled = !page;
  $('next').disabled = page+1>=pages;
  const editable = visible.filter(x=>!x.locked);
  $('page').disabled = !editable.length;
  $('page').checked = editable.length>0 && editable.every(x=>selected.has(x.id));
  $('page').indeterminate = !$('page').checked && editable.some(x=>selected.has(x.id));
  $('page').onchange = () => {
    for (const x of editable) $('page').checked ? selected.add(x.id) : selected.delete(x.id);
    update();
  };
  $('items').replaceChildren();
  if (!visible.length) $('items').append(node('p','No matches. Try another filter.'));
  for (const x of visible) {
    const line = document.createElement('label');
    const box = Object.assign(document.createElement('input'),{type:'checkbox',disabled:x.locked,checked:selected.has(x.id)});
    box.onchange = () => {
      box.checked ? selected.add(x.id) : selected.delete(x.id);
      update();
      document.getElementById(x.id)?.focus({preventScroll:true});
    };
    box.id = x.id;
    const art = node('div','🌳');
    art.className = 'thumb';
    if (/^https:\/\/(gateway\.pinata\.cloud|ipfs\.io|dweb\.link)\/ipfs\//.test(x.image)) {
      const img = Object.assign(new Image(),{loading:'lazy',alt:'',referrerPolicy:'no-referrer'});
      img.onerror = () => { art.textContent = '🌳'; };
      img.src = x.image;
      art.replaceChildren(img);
    }
    const info = document.createElement('div'), price = document.createElement('div');
    info.append(node('strong','NFTree #'+x.number),node('p',x.rarity+' · '+x.source+(x.ask?' · '+sui(x.ask)+' SUI':'')));
    const d = drafts[x.id];
    price.append(node('strong',d && !x.locked?sui(d.price)+' SUI':state(x)),
      node('p',x.locked?x.reason:d?(current(x)?state(x):'Recheck source'):'Review required'));
    line.append(box,art,info,price);
    $('items').append(line);
  }
}

function preview() {
  $('split').replaceChildren();
  feedback('');
  $('save').disabled = true;
  const list = chosen();
  $('stage').disabled = !list.length || !list.every(current)
    || (list.length>1 && !!$('price').value)
    || (list.length===1 && current(list[0]) && $('price').value!==sui(drafts[list[0].id].price));
  if (!selected.size || !$('price').value) return;
  try {
    const price = priceMist($('price').value);
    const split = allocation(price,$('ref').checked);
    for (const [label,value] of [['Tree Treasury',split.treasury],['Tree Fund donation',split.donation],
      ['Referral',split.referral],['Project dev fee',split.project]]) {
      const line = node('div',label);
      line.append(node('strong',sui(value)+' SUI'));
      $('split').append(line);
    }
    $('save').disabled = false;
  } catch (err) { feedback(err.message); }
}

function update() {
  draw();
  const list = chosen(), one = list.length === 1 && list[0];
  $('jump').hidden = !list.length;
  $('selection').textContent = one?'NFTree #'+one.number:list.length?list.length+' selected':'Select an NFTree';
  $('details').replaceChildren();
  if (one) $('details').append(node('p',one.id));
  if (list.length) $('details').append(node('p',list.some(x=>x.source==='TradePort')?
    'TradePort remains active. Check custody before any future listing.':'Unsold history and custody require independent review.'));
  $('price').value = one && drafts[one.id]?sui(drafts[one.id].price):'';
  $('price').disabled = $('clear').disabled = !list.length;
  $('save').textContent = list.length>1?'Apply price to '+list.length+' drafts':'Save draft';
  $('stage').textContent = list.every(x=>state(x)==='For review') && list.length?'Return to draft':'Mark for review';
  $('remove').disabled = !list.some(x=>drafts[x.id]);
  preview();
}
function reset() {
  selected.clear();
  page = 0;
  update();
}
function change(action) {
  const list = chosen();
  if (!review || !list.length) return;
  const next = {...drafts};
  const stage = !list.every(x=>state(x)==='For review');
  if (action==='stage' && !list.every(current)) return;
  if (action==='remove' && !confirm('Discard selected local drafts? No external listings will change.')) return;
  if (action==='save' && list.length>1 && !confirm('Set the same price for all '+list.length+' selected NFTrees?')) return;
  try {
    for (const x of list) {
      if (action==='remove') delete next[x.id];
      else if (action==='stage') next[x.id] = {...next[x.id],review:stage};
      else next[x.id] = {price:priceMist($('price').value),source:x.source,ask:x.ask,review:false};
    }
    if (localStorage.getItem(storageKey)!==stored) throw Error();
    const json = JSON.stringify(next);
    localStorage.setItem(storageKey,json);
    stored = json;
    drafts = next;
  } catch { feedback('Could not save. Check storage and refresh before retrying.'); return; }
  reset();
  feedback(action==='remove'?'Drafts discarded.':'Saved in this browser.');
}

function download() {
  if (!review || localStorage.getItem(storageKey)!==stored) { status('Drafts changed in another tab. Refresh before exporting.'); return; }
  const items = rows.filter(x=>!x.locked && drafts[x.id]).map(x=>({
    original:x.id,number:x.number,source:x.source,externalPriceMist:x.ask,
    proposedMist:drafts[x.id].price,proposedSui:sui(drafts[x.id].price),
    status:current(x)?state(x):'Recheck source',approved:false,
  }));
  const data = JSON.stringify({purpose:'Planning only',admin,exported:new Date(),items},null,2);
  const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  Object.assign(document.createElement('a'),{href:url,download:'NFTree-drafts.json'}).click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}

function start() {
  $('required').textContent = 'Required Sui address · '+admin;
  $('detect').onclick = detect;
  $('open').onclick = open;
  $('lock').onclick = lock;
  $('refresh').onclick = refresh;
  $('export').onclick = download;
  for (const id of ['search','source','view']) $(id).oninput = reset;
  $('prev').onclick = () => { page--; selected.clear(); update(); };
  $('next').onclick = () => { page++; selected.clear(); update(); };
  $('price').oninput = $('ref').onchange = preview;
  $('editor').onsubmit = e => { e.preventDefault(); change('save'); };
  $('remove').onclick = () => change('remove');
  $('stage').onclick = () => change('stage');
  $('clear').onclick = () => { selected.clear(); update(); };
  window.addEventListener('pagehide',lock);
  $('open').disabled = true;
  const sdk = document.createElement('script');
  sdk.onload = () => api().onWalletsChanged(detect);
  sdk.onerror = () => status('Wallet tools unavailable. Reload to retry.');
  sdk.src = '/assets/nftree-wallet-mint.js';
  document.head.append(sdk);
}
if (location.origin === 'https://nftree.net' && window.top === window) start();
else document.body.textContent = 'Open this dashboard directly on NFTree.net.';
