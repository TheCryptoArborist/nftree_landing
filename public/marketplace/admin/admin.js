import {mountEnrollment} from './enrollment.js';
import { walletRows, walletMarks, walletReport } from './wallet-pilot.js';
import { markedIds, pilotReport, clearMarks } from './pilot.js';
import { admin, inventory, priceMist, sui, tradePortPlan, checkSnapshot, copyBatch, draft } from './model.js?v=6';
import { allocation } from '../allocation.js';
import { providers, accounts, hasAdmin, requestAccounts, watchAccounts, signReview } from './session.js?v=2';
import { mergeDrafts } from './draft-import.js';

const $ = id => document.getElementById(id);
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
let wallets = [], activeWallet;
const registry = () => window.NFTreeAdminRegistry;
const storageKey = 'nftree:inventory:v1:'+admin;
const selected = new Set();
const size = 16;
let busy = false;
let rows = [], drafts = {}, page = 0, epoch = 0, unsubscribe, review, stored, timer;
const status = text => { $('status').textContent = text; };
const feedback = text => { $('feedback').textContent = text; };
const chosen = () => rows.filter(x=>selected.has(x.id) && !x.locked);
const current = x => drafts[x.id]?.source === x.source && drafts[x.id]?.ask === x.ask
  && (x.source !== 'TradePort' || (x.listing && drafts[x.id]?.listing === x.listing
    && drafts[x.id].kiosk === x.kiosk && drafts[x.id].listingObject === x.listingObject && drafts[x.id].listedAt === x.listedAt));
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

let pilotSession;
function clearPrices() {
  pilotSession?.abort();
  pilotSession=null;
  $('priceReview').hidden=true;
  $('priceReview').replaceChildren();
}
async function showPrices() {
  clearPrices();
  if (location.origin!=='https://admin.nftree.net' || externalMode || !review || $('workspace').inert) return;
  const session=pilotSession=new AbortController();
  const panel=$('priceReview');
  const valid=()=>!session.signal.aborted && !!review && !$('workspace').inert &&
    hasAdmin(activeWallet) && localStorage.getItem(storageKey)===stored;
  try {
    mountEnrollment($('buyerEnrollment'),activeWallet,valid,session.signal);
    const {mount}=await import('./inventory-preview.js?v=7');
    if (!valid()) return;
    mount(panel,rows,drafts,(row,price)=>{
      if (!valid() || row.locked || !rows.includes(row)) throw Error();
      persist({...drafts,[row.id]:draft(row,price)},true);
      reset();
      status('Saved #'+row.number+' at '+sui(price)+' SUI in this browser. Review marks for this item cleared.');
    },valid,session.signal,activeWallet);
    panel.hidden=false;
  } catch {
    if (!session.signal.aborted) {
      panel.textContent='Approval preview unavailable. You can still edit drafts below.';
      panel.hidden=false;
    }
  }
}
function lock() {
  clearPrices();
  epoch++;
  externalMode = false;
  if ($('report').open) $('report').close();
  clearReport();
  $('clearPilot').hidden = true;
  $('pilot').disabled = true;
  $('pilot').textContent = 'Check pilot batch';
  $('pilotHint').textContent = '';
  $('workspace').inert = true;
  $('workspace').toggleAttribute('data-locked',true);
  $('workspace').hidden = $('adminBar').hidden = $('adminBar').inert = true;
  $('tradePlan').hidden = $('jump').hidden = true;
  $('page').onchange = null;
  $('page').checked = $('page').indeterminate = false;
  $('save').textContent = 'Save draft';
  $('stage').textContent = 'Mark for review';
  busy = false;
  clearTimeout(timer);
  unsubscribe?.();
  activeWallet = unsubscribe = review = stored = null;
  rows = [];
  $('planSummary').textContent = $('planStatus').textContent = '';
  $('copyAll').onclick = $('copySelected').onclick = null;
  drafts = {};
  selected.clear();
  $('switchWallet').hidden = $('lock').hidden = true;
  $('switchWallet').textContent = 'Wallet';
  $('heading').textContent = 'Inventory';
  for (const tab of tabs) {
    tab.querySelector('span')?.remove();
    tab.setAttribute('aria-pressed',String(tab===tabs[0]));
  }
  $('gate').hidden = false;
  resetPicker();
  for (const id of ['details','items','split','counts','stamp','selection','feedback','matches','position']) $(id).replaceChildren();
  for (const id of ['price','search','view','source']) $(id).value = '';
  $('selection').textContent = 'Select an NFTree';
  status('Workspace locked.');
}
let shared = [];
function controls() {
  $('wallet').disabled = busy || !$('wallet').value;
  $('detect').disabled = busy;
  $('connect').disabled = $('wallet').disabled;
  $('account').disabled = busy || !shared.length;
  $('resetAdmin').disabled = busy;
  $('open').disabled = busy || !shared.includes(admin) || $('account').value !== admin;
}
function resetPicker() {
  shared = [];
  $('account').replaceChildren(new Option('Sui account',''));
  $('resetAdmin').hidden = $('help').hidden = true;
  $('walletHelp').open = false;
  $('connect').textContent = 'Connect wallet';
  controls();
}
function showShared(wallet,requested=false) {
  shared = accounts(wallet).map(a=>a.address);
  const authorized = shared.includes(admin);
  $('account').replaceChildren(...shared.map(address=>new Option(
    (address === admin ? 'Project admin · ' : '')+address.slice(0,10)+'…'+address.slice(-8),address)));
  if (authorized) $('account').value = admin;
  else {
    $('account').add(new Option('Admin access needed',''),0);
    $('account').value = '';
  }
  $('help').hidden = authorized;
  $('walletHelp').open = requested && !authorized;
  $('resetAdmin').hidden = false;
  $('connect').textContent = authorized ? 'Refresh accounts' : 'Request access';
  selectAccount();
}

function chooseWallet() {
  unsubscribe?.();
  unsubscribe = null;
  resetPicker();
  const wallet = wallets[$('wallet').value];
  activeWallet = wallet;
  status('');
  if (!wallet) return;
  unsubscribe = watchAccounts(wallet,authorized=>{
    if (wallet !== activeWallet) return;
    if (busy || review) {
      if (!authorized && shared.includes(admin)) lock();
      return;
    }
    showShared(wallet);
  });
  if (accounts(wallet).length) showShared(wallet);
}

function detect() {
  if (!registry()) return;
  const available = providers(registry());
  if (busy || review) {
    if (activeWallet && !available.includes(activeWallet)) lock();
    else return;
  }
  wallets = available;
  $('wallet').replaceChildren(...wallets.map((w,i)=>new Option(w.name,String(i))));
  const preferred = wallets.includes(activeWallet) ? activeWallet : wallets.find(hasAdmin);
  if (preferred) $('wallet').value = String(wallets.indexOf(preferred));
  chooseWallet();
  if (!wallets.length) status('Open NFTree.net in a Sui wallet browser or enable your wallet extension.');
}

function selectAccount() {
  controls();
  status($('account').value === admin ? 'Project admin selected. Verify to open inventory.' :
    shared.includes(admin) ? 'Select the address marked Project admin.' :
      'The admin address is not shared. You can stay signed in on the homepage.');
}

async function connect() {
  if (busy || review) return;
  if (!activeWallet) chooseWallet();
  if (!activeWallet) return;
  const wallet = activeWallet;
  busy = true;
  const attempt = ++epoch;
  controls();
  status('Checking admin access in '+wallet.name+'…');
  try {
    await requestAccounts(wallet);
    if (attempt === epoch) showShared(wallet,true);
  } catch {
    if (attempt === epoch) status('Unlock your wallet and allow the project account, then try again.');
  } finally {
    if (attempt === epoch) { busy = false; controls(); }
  }
}

async function get(url, options = {}) {
  const res = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),...options});
  if (!res.ok) throw Error();
  return res.json();
}

async function open() {
  if (busy || review || $('account').value !== admin || !shared.includes(admin)) return;
  busy = true;
  controls();
  const attempt = ++epoch;
  try {
    const wallet = activeWallet;
    if (!wallet || !providers(registry()).includes(wallet)) throw Error('Wallet unavailable');
    const time = Date.now(), nonce = crypto.randomUUID().replaceAll('-','');
    status('Sign the read-only inventory message in your wallet.');
    const signature = await signReview(wallet,time,nonce);
    if (attempt !== epoch) return;
    const result = await get(location.origin === 'https://admin.nftree.net' ? '/review' : '/.netlify/functions/nftree-inventory-review',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({time,nonce,signature})
    });
    if (attempt !== epoch) return;
    if (!hasAdmin(wallet)) throw Error('Account changed');
    review = result;
    timer = setTimeout(lock,30*60*1000);
    $('gate').hidden = true;
    $('switchWallet').hidden = $('lock').hidden = false;
    await refresh();
  } catch (err) {
    if (attempt !== epoch) return;
    lock();
    status('Verification failed or expired. Reconnect to try again.');
  }
}

let externalMode = false;
const walletScan = () => get('/api/nftree-grove?owner='+admin);
async function snapshot(external) {
  if (!external) {
    const grove = await walletScan();
    return {grove, fresh:walletRows(review,grove,Date.now())};
  }
  const [grove,feed] = await Promise.all([get('/api/nftree-grove?tradeport=1&owner='+admin),get('/api/nftree-listings')]);
  checkSnapshot(grove,feed,Date.now());
  return {grove,feed,fresh:inventory(review,grove,feed).filter(x=>x.source==='TradePort')};
}
const stamp = (grove,feed) => 'Sui scan '+new Date(grove.fetchedAt).toLocaleString()+
  (feed?' · TradePort '+new Date(feed.fetchedAt).toLocaleString():' · Direct wallet drafts only. Kiosks are locked.')+
  ' · Workspace locks after 30 minutes.';

async function refresh() {
  clearPrices();
  const attempt = epoch;
  selected.clear();
  $('adminBar').inert = $('workspace').inert = true;
  const requested = $('source').value==='TradePort';
  status(requested?'Checking optional TradePort inventory…':'Reading direct Sui inventory…');
  try {
    let data;
    try { data = await snapshot(requested); }
    catch (error) {
      if (!requested || attempt!==epoch) throw error;
      $('source').value = $('view').value = '';
      data = await snapshot(false);
    }
    if (attempt !== epoch) return;
    if (!hasAdmin(activeWallet)) throw Error();
    const {grove,feed,fresh} = data;
    externalMode = !!feed;
    rows = fresh;
    try { readDrafts(); }
    catch { lock(); status('Browser drafts could not be read. Nothing was overwritten. Check site storage.'); return; }
    $('stamp').textContent = stamp(grove,feed);
    $('workspace').removeAttribute('data-locked');
    $('adminBar').hidden = $('adminBar').inert = $('workspace').inert = $('workspace').hidden = false;
    $('switchWallet').textContent = 'Switch wallet';
    status(requested && !feed?'TradePort unavailable. Showing Sui inventory. External drafts are preserved.':'');
    reset();
    showPrices();
  } catch {
    if (attempt !== epoch) return;
    lock();
    status('Inventory incomplete. Reconnect to retry. Existing drafts are unchanged.');
  }
}

const tabs = [...document.querySelectorAll('#adminBar [data-view]')];
function syncTabs() {
  const source = $('source').value, view = $('view').value;
  const currentTab = tabs.find(t=>t.dataset.view===view && (t.dataset.source===source || (view && externalMode)));
  for (const tab of tabs) {
    tab.setAttribute('aria-pressed',String(tab === currentTab));
    const {view,source} = tab.dataset;
    const total = rows.filter(x=>(!source || x.source===source) && (!view || state(x)===view)).length;
    tab.querySelector('span')?.remove();
    if (view || (source==='TradePort')===externalMode) tab.append(node('span',String(total)));
  }
  $('heading').textContent = currentTab?.firstChild.textContent || [source,view].filter(Boolean).join(' · ');
}

function draw() {
  syncTabs();
  const q = $('search').value.trim().toLowerCase();
  const results = rows.filter(x=>(!$('view').value || state(x) === $('view').value)
    && (!$('source').value || x.source === $('source').value)
    && ('#'+x.number+' '+x.id+' '+x.rarity).toLowerCase().includes(q));
  $('tradePlan').hidden = $('source').value !== 'TradePort';
  if (!$('tradePlan').hidden) {
    const plan = tradePortPlan(results,drafts);
    const subset = tradePortPlan(chosen(),drafts);
    $('planSummary').textContent = plan.additions.length+' new drafts · '+sui(plan.total)+' SUI in asking prices · '+
      plan.existing+' existing · '+plan.held+' locked across all matching pages';
    $('copyAll').disabled = !plan.additions.length;
    $('copySelected').disabled = !subset.additions.length;
    $('copyAll').textContent = 'Copy all matching ('+plan.additions.length+')';
    $('copySelected').textContent = 'Copy selected ('+subset.additions.length+')';
    $('copyAll').onclick = () => copyPrices(plan);
    $('copySelected').onclick = () => copyPrices(subset);
  }
  const pages = Math.max(1,Math.ceil(results.length/size));
  page = Math.min(page,pages-1);
  const visible = results.slice(page*size,(page+1)*size);
  const active = rows.filter(x=>!x.locked && drafts[x.id]);
  const missing = Object.keys(drafts).length-active.length;
  $('counts').textContent = rows.length+' NFTrees · '+active.length+' drafts · '+active.filter(x=>state(x)==='For review').length+' for review'
    +(missing?' · '+missing+' unavailable drafts withheld':'');
  $('export').disabled = !active.length;
  const marked = (externalMode?markedIds:walletMarks)(drafts).length;
  $('clearPilot').hidden = !marked;
  $('pilot').disabled = !marked || (!externalMode && marked>3);
  $('pilot').textContent = 'Check '+(externalMode?'TradePort':'wallet')+' pilot ('+marked+')';
  $('pilotHint').textContent = externalMode?'Only marked TradePort drafts are checked.':
    'Mark one to three direct wallet drafts for review. The pilot rechecks ownership and prices without publishing.';
  $('position').textContent = (page+1)+' / '+pages;
  $('matches').textContent = results.length+' results';
  $('prev').disabled = !page;
  $('next').disabled = page+1>=pages;
  const editable = visible.filter(x=>!x.locked);
  $('page').disabled = !editable.length;
  if (visible.length && !editable.length) $('matches').textContent += ' · All items on this page are locked. Try Next or open Drafts.';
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
  $('planStatus').textContent = '';
  selected.clear();
  page = 0;
  update();
}
function persist(next,keepPrices=false) {
  if (localStorage.getItem(storageKey)!==stored) throw Error();
  const json = JSON.stringify(next);
  localStorage.setItem(storageKey,json);
  stored = json;
  drafts = next;
  if (!keepPrices) queueMicrotask(showPrices);
}
async function importDrafts(file) {
  if (!review || $('workspace').inert) return;
  const attempt = epoch;
  $('workspace').inert = $('adminBar').inert = true;
  try {
    if (file.size > 10000000) throw Error();
    const data = JSON.parse(await file.text());
    if (attempt !== epoch || !review) return;
    status('Checking draft prices and custody against current inventory…');
    const {grove,feed,fresh} = await snapshot(externalMode);
    if (attempt !== epoch || !review) return;
    const {next,added,skipped} = mergeDrafts(data,fresh,drafts);
    if (!added) return status('No new matching drafts. Skipped '+skipped+' existing, changed or unavailable items.');
    if (!confirm('Import '+added+' drafts and skip '+skipped+'? Existing prices stay unchanged. Imported drafts need review.'))
      return status('Import cancelled.');
    if (attempt !== epoch || !review || !hasAdmin(activeWallet)) return;
    if (feed) checkSnapshot(grove,feed,Date.now());
    else walletRows(review,grove,Date.now());
    persist(next);
    rows = fresh;
    $('stamp').textContent = stamp(grove,feed);
    reset();
    status('Imported '+added+(added === 1 ? ' draft.' : ' drafts.')+' Skipped '+skipped+'. Review prices in Drafts.');
  } catch {
    if (attempt === epoch) status('Refresh inventory and choose an original NFTree-drafts.json export under 10 MB. Check browser storage if this persists.');
  } finally {
    if (attempt === epoch) $('workspace').inert = $('adminBar').inert = false;
  }
}

async function copyPrices(plan) {
  if (!review || !plan.additions.length || $('workspace').inert) return;
  if (!confirm('Copy '+plan.additions.length+' TradePort prices totaling '+sui(plan.total)+
      ' SUI into new browser drafts? Existing drafts and live listings stay unchanged.')) return;
  const attempt = epoch;
  $('workspace').inert = true;
  $('adminBar').inert = true;
  $('planStatus').textContent = 'Rechecking custody and listing prices…';
  try {
    const [grove,feed] = await Promise.all([get('/api/nftree-grove?tradeport=1&owner='+admin),get('/api/nftree-listings')]);
    if (attempt !== epoch || !review) return;
    checkSnapshot(grove,feed,Date.now());
    const fresh = inventory(review,grove,feed);
    persist(copyBatch(plan,fresh,drafts));
  } catch {
    if (attempt === epoch) $('planStatus').textContent = 'Nothing copied. Refresh inventory and check browser storage before retrying.';
    return;
  } finally {
    if (attempt === epoch) $('workspace').inert = $('adminBar').inert = false;
  }
  reset();
  $('planStatus').textContent = plan.additions.length+' drafts saved. Open Drafts to edit prices or mark items for review.';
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
      else next[x.id] = draft(x,priceMist($('price').value));
    }
    persist(next);
  } catch { feedback('Could not save. Check storage and refresh before retrying.'); return; }
  reset();
  feedback(action==='remove'?'Drafts discarded.':'Saved in this browser.');
}

function download() {
  if (!review || localStorage.getItem(storageKey)!==stored) { status('Drafts changed in another tab. Refresh before exporting.'); return; }
  const items = rows.filter(x=>!x.locked && drafts[x.id]).map(x=>({
    original:x.id,number:x.number,source:x.source,externalPriceMist:x.ask,
    tradePortListing:x.listing,kiosk:x.kiosk,listingObject:x.listingObject,listedAt:x.listedAt,
    proposedMist:drafts[x.id].price,proposedSui:sui(drafts[x.id].price),
    status:current(x)?state(x):'Recheck source',approved:false,
  }));
  saveJSON({purpose:'Planning only',admin,exported:new Date(),items},'NFTree-drafts.json');
}

function saveJSON(value,filename) {
  const data = JSON.stringify(value,null,2);
  const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
  Object.assign(document.createElement('a'),{href:url,download:filename}).click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}

function clearReport() {
  $('reportTables').replaceChildren();
  $('reportTime').textContent = '';
  $('saveReport').onclick = null;
}
function reportTable(title,columns,lines) {
  const table = node('table','');
  table.append(node('caption',title));
  const head = table.createTHead().insertRow();
  for (const col of columns) head.append(node('th',col));
  const body = table.createTBody();
  for (const line of lines) {
    const row = body.insertRow();
    for (const value of line) row.insertCell().textContent = value;
  }
  $('reportTables').append(table);
}
function showReport(report) {
  clearReport();
  const {items,totals} = report;
  const direct = report.source==='Wallet';
  $('pilotSource').textContent = (direct?'Direct Sui wallet':'TradePort')+' · Planning only';
  $('custodyNote').textContent = direct?'No listings created. Unsold history and owner approval still require review.':
    'All listings remain on TradePort. Unsold history, release from custody and owner approval still need separate review.';
  $('reportTime').textContent = items.length+' checked · '+new Date(report.checkedAt).toLocaleString();
  const prices = (name,custody,x) => direct?[name,custody,sui(x.proposed)]:[name,custody,sui(x.tradePort),sui(x.proposed)];
  reportTable('Asking prices in SUI',direct?['NFTree','Custody','Proposed']:['NFTree','Custody','TradePort','Proposed'],[
    ...items.map(x=>prices('#'+x.number,x.custody,x)),prices('Total','',totals)
  ]);
  reportTable('Projected distribution in SUI',['Recipient','With referral','Direct'],
    [['Tree Treasury','treasury'],['Tree Fund donation','donation'],['Referral','referral'],['Project dev fee','project']]
      .map(([name,key])=>[name,sui(totals.withReferral[key]),sui(totals.direct[key])]));
  $('saveReport').onclick = () => {
    if (!review || localStorage.getItem(storageKey)!==stored) {
      $('report').close();
      status('Drafts changed. Refresh and check the batch again.');
      return;
    }
    saveJSON(report,'NFTree-pilot-review.json');
  };
  $('report').showModal();
}
async function checkPilot() {
  if (!review || $('workspace').inert || !(externalMode?markedIds:walletMarks)(drafts).length) return;
  const attempt = epoch;
  $('workspace').inert = $('adminBar').inert = true;
  status('Checking current custody and saved prices…');
  try {
    const {grove,feed} = await snapshot(externalMode);
    if (attempt !== epoch || !review) return;
    if (!hasAdmin(activeWallet) || localStorage.getItem(storageKey)!==stored) throw Error();
    const report = feed ? pilotReport(review,grove,feed,drafts,Date.now()) :
      walletReport(review,grove,drafts,Date.now());
    status('');
    showReport(report);
  } catch (err) {
    if (attempt !== epoch) return;
    const reason = err.message.startsWith('Recheck ') ? err.message : 'Inventory or draft details could not be confirmed.';
    status(reason+' Refresh inventory and review the marked drafts. Nothing was changed.');
  } finally {
    if (attempt === epoch) $('workspace').inert = $('adminBar').inert = false;
  }
}

function start() {
  $('required').textContent = 'Required Sui address · '+admin;
  $('account').title = 'Project admin · '+admin;
  for (const tab of tabs) tab.onclick = () => {
    if (!review || $('adminBar').inert) return;
    $('source').value = externalMode && tab.dataset.view ? 'TradePort' : tab.dataset.source;
    $('view').value = tab.dataset.view;
    $('search').value = '';
    sourceChanged();
  };
  $('switchWallet').onclick = () => {
    if (review) {
      lock();
      detect();
      status('Choose a wallet and connect here to select an account.');
    }
    $('wallet').focus();
  };
  $('wallet').onchange = chooseWallet;
  $('connect').onclick = connect;
  $('resetAdmin').onclick = () => {
    lock();
    status('Admin selection cleared. Choose a wallet or connect again.');
    $('wallet').focus();
  };
  $('account').onchange = selectAccount;
  $('detect').onclick = detect;
  $('open').onclick = open;
  $('lock').onclick = lock;
  $('refresh').onclick = refresh;
  $('export').onclick = download;
  if (location.origin === 'https://admin.nftree.net') {
    $('importDrafts').hidden = false;
    $('importDrafts').onclick = () => $('draftFile').click();
    $('draftFile').onchange = () => {
      const file = $('draftFile').files[0];
      $('draftFile').value = '';
      if (file) importDrafts(file);
    };
  }
  $('pilot').onclick = checkPilot;
  $('clearPilot').onclick = () => {
    if (!review || !confirm('Clear review marks for '+(externalMode?'TradePort':'wallet')+' drafts? Prices stay saved.')) return;
    try {
      const next = {...drafts};
      for (const id of walletMarks(drafts)) next[id] = {...drafts[id],review:false};
      persist(externalMode?clearMarks(drafts):next);
    }
    catch { status('Refresh inventory before changing marks.'); return; }
    reset();
    status('Pilot marks cleared. Draft prices preserved.');
  };
  $('report').onclose = clearReport;
  function sourceChanged() {
    if (review && ($('source').value==='TradePort')!==externalMode) return refresh();
    reset();
  }
  $('source').oninput = sourceChanged;
  for (const id of ['search','view']) $(id).oninput = reset;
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
  sdk.onload = () => {
    registry().on('register',detect);
    registry().on('unregister',detect);
    detect();
  };
  sdk.onerror = () => status('Wallet tools unavailable. Reload to retry.');
  sdk.src = '/assets/nftree-admin-registry.js?v=1';
  document.head.append(sdk);
}
if (['https://nftree.net','https://admin.nftree.net'].includes(location.origin) && window.top === window) start();
else document.body.textContent = 'Open this dashboard directly on NFTree.net.';
