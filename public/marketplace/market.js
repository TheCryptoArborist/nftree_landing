import {consentText,adminText} from './enrollment-message.js';
import {reviewMessage,checkBuyerReview} from './buyer-review.js';
import { pausedListing } from './paused-listing.js?v=2';
import { catalogRows, checkChallenge, checkReview, selection } from './checkout.js?v=2';
import { SUI_NETWORK, proofText, validWallet, orderConsent } from './protocol.js?v=5';
import { allocation, poolPrice } from './allocation.js';
import { artwork } from '../grove-media.js';
import { suiPrice, tradeportLink } from '../grove-market.js';
import { rarityStyle } from '../card-design.js';

const $ = id => document.getElementById(id);
const ui = (tag, text, css) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (css) node.className = css;
  return node;
};
const money = value => suiPrice(String(value));
const short = wallet => wallet.slice(0,6)+'…'+wallet.slice(-4);
const origin = 'https://nftree.net';
let unsubscribe, account;
let view = new URLSearchParams(location.search).get('source') === 'official' ? 'official' : 'external', limit = 16;
const catalogs = {official:[],external:[]};
const wallet = () => window.NFTreeWalletMint;
import {media,readTradePort,watchTradePort} from './port-feed.js';
let lastCheck = '';
const availability = {official:'idle',external:'idle'};
const names = { official:'NFTree.net', external:'TradePort' };

function presentAccount() {
  window.dispatchEvent(new CustomEvent('nftree:account',{detail:account ?? null}));
  $('wallet').textContent = account ? short(account.accountAddress) : 'Connect wallet';
}

function resetAccount() {
  if ($('detail').open) $('detail').close();
  unsubscribe?.();
  unsubscribe = account = null;
  $('detail').close();
  $('picker').close();
  presentAccount();
}

function actionButton(parent, label, run) {
  const button = ui('button',label);
  button.onclick = async () => {
    button.disabled = true;
    try { await run(); }
    catch (err) { $(parent === $('choices') ? 'walletStatus' : 'result').textContent = err.message; }
    finally { button.disabled = false; }
  };
  parent.append(button);
}

let pickerVersion = 0;
function chooseWallet(resume) {
  const attempt = ++pickerVersion;
  const choices = $('choices');
  choices.replaceChildren();
  $('walletStatus').textContent = account?.accountAddress || '';
  if (account) {
    actionButton(choices,'Disconnect',async () => {
      const previous = account;
      resetAccount();
      await wallet().disconnectWallet(previous);
    });
  } else {
    for (const name of wallet()?.availableWalletNames() ?? []) {
      actionButton(choices, name, async () => {
        const connected = await wallet().connectWallet({ walletName:name });
        if (attempt !== pickerVersion || !$('picker').open || account) return;
        if (!validWallet(connected.account)) throw Error('Select a Sui account.');
        $('picker').close();
        account = { walletName:connected.walletName, accountAddress:connected.account };
        unsubscribe = wallet().onConnectedWalletChange(account, state => {
          if (!state.connected || state.account !== account?.accountAddress) resetAccount();
        });
        presentAccount();
        if (resume && $('detail').open && $('detail').dataset.id === resume.id) officialReview(resume);
      });
    }
    if (!choices.children.length) $('walletStatus').textContent = 'Open NFTree.net in a Sui wallet browser or enable a Sui wallet extension.';
  }
  $('picker').showModal();
}

function row(label,value) {
  $('summary').append(ui('dt',label),ui('dd',value));
}

let generation = 0;
async function official(fields) {
  const response = await fetch('/.netlify/functions/nftree-partners',{
    method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
    redirect:'error',body:JSON.stringify({...fields,network:SUI_NETWORK}),signal:AbortSignal.timeout(16000),
  });
  const result = await response.json();
  if (!response.ok || result.network !== SUI_NETWORK) throw Error('Refresh the listing and try again.');
  return result;
}

function disabledPayment() {
  const pay = ui('button','Buy now · Payments disabled');
  pay.disabled = true;
  $('actions').append(pay);
}

function breakdown(price,referred) {
  const split = allocation(price,referred);
  row('Tree Treasury',money(split.treasury));
  row('Tree Fund donation',money(split.donation));
  row('Project dev fee',money(split.project));
  row(referred ? 'Referral · 4%' : 'Referral',money(split.referral));
  $('summary').append(ui('dt','Total before gas','total'),ui('dd',money(price),'total'));
}

// This dialog has its own wallet scope. Checking eligibility must never trigger
// the referral panel's first-click registration or the legacy order flow.
let stopBuyerReview=()=>{};
function buyerPanel(item){
  const version=++generation;
  stopBuyerReview();
  let off, timer, stopped=false;
  const current=()=>!stopped && generation===version && $('detail').open;
  stopBuyerReview=()=>{ stopped=true; off?.(); clearTimeout(timer); };
  const actions=$('actions'), result=$('result'), summary=$('summary');
  function clear(){
    summary.replaceChildren();
    row('Price before gas',money(item.price));
    result.textContent='';
    actions.replaceChildren();
  }
  function finish(text){
    if(!current())return;
    stopBuyerReview();
    clear();
    $('terms').textContent='Opening soon. No payment or registration.';
    result.textContent=text;
    const retry=ui('button','Check again');
    retry.onclick=()=>buyerPanel(item);
    actions.append(retry);
    disabledPayment();
  }
  clear();
  $('terms').textContent='Opening soon. Verify a personal message to check this wallet. No registration, payment or gas.';
  const sdk=wallet();
  async function select(walletName){
    clear();
    disabledPayment();
    result.textContent='Choose your Sui mainnet account in your wallet.';
    try {
      const accounts=await sdk.inventoryAccounts(walletName);
      if(!current())return;
      const buyers=accounts.filter(a=>validWallet(a) && (!account || a===account.accountAddress));
      if(!buyers.length)throw Error();
      clear();
      for(const buyer of buyers){
        const button=ui('button','Verify '+short(buyer));
        button.title=buyer;
        button.onclick=()=>verify(walletName,buyer);
        actions.append(button);
      }
      disabledPayment();
    } catch {finish('No matching wallet shared. Check your Sui mainnet account.');}
  }
  async function verify(walletName,buyer){
    if(!current())return;
    clear();
    disabledPayment();
    row('Buyer',short(buyer));
    result.textContent='Review the personal message in your wallet.';
    try {
      const connected={walletName,accountAddress:buyer};
      off=sdk.onConnectedWalletChange(connected,state=>{
        if(!state.connected || state.account!==buyer)finish('Wallet changed. Verify again.');
      });
      const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
      const ticket={wallet:buyer,nonce,expires:Date.now()+120000};
      timer=setTimeout(()=>finish('Review expired.'),120000);
      const {signature}=await sdk.signInventoryReview({...connected,message:reviewMessage(ticket)});
      if(!current())return;
      result.textContent='Checking the listing and referral…';
      const response=await official({action:'buyer2501',...ticket,signature});
      if(!current())return;
      const quote=checkBuyerReview(ticket,response);
      $('terms').textContent='Read-only check at checkpoint '+quote.checkpoint+'. No payment or registration.';
      clearTimeout(timer);
      timer=setTimeout(()=>finish('Review expired.'),quote.expires-Date.now());
      const referred=quote.status==='referred';
      if(quote.split){
        summary.replaceChildren();
        row('Buyer',short(buyer));
        if(referred)row('Referrer',short(quote.recipient));
        breakdown(quote.price,referred);
      }
      result.textContent={
        referred:'4% referral verified. NFTree.net sales are opening soon.',
        direct:'Direct eligibility verified. No referral commission applies.',
        referralPending:'Permanent referral verified. Marketplace enrollment is pending. Checkout is blocked.',
        pending:'Marketplace enrollment is pending. No commission has been assigned.',
        hold:'Referral needs review. Checkout is blocked.'
      }[quote.status];
      if(quote.status==='referralPending' && quote.offer){
        const policy=quote.offer;
        if(policy.buyer!==buyer||policy.mode!=='referred')throw Error();
        const message=consentText(policy);
        const terms=ui('details');
        terms.append(ui('summary','Review enrollment terms'),ui('p',message));
        const consent=ui('button','Sign enrollment consent only');
        $('terms').textContent='Enrollment would be public across the marketplace. Your permanent referrer would earn 1 SUI (4%) on this sale.';
        actions.prepend(ui('strong','Permanent referrer'),ui('div',policy.recipient,'consent-address'),terms,consent);
        result.textContent='Signing creates a private receipt only. No payment or enrollment.';
        consent.onclick=async()=>{
          if(!current())return;
          consent.disabled=true;
          try{
            if(Date.now()>=quote.expires)throw Error();
            const signed=await sdk.signInventoryReview({...connected,message});
            if(!current()||Date.now()>=quote.expires)return;
            const response=await official({action:'enrollmentConsent',wallet:buyer,nonce:policy.nonce,until:policy.until,signature:signed.signature});
            if(!current())return;
            if(response.payments!==false||typeof response.receipt!=='string'||
              !response.receipt.startsWith('NFT2501.'+policy.until+'.'+policy.nonce+'.'))throw Error();
            adminText(response.receipt,Date.now());
            clearTimeout(timer);
            timer=setTimeout(()=>finish('Receipt expired.'),policy.until-Date.now());
            const code=ui('input');
            code.readOnly=true;code.value=response.receipt;
            code.setAttribute('aria-label','Private consent receipt');
            const copy=ui('button','Copy private receipt');
            copy.onclick=async()=>{
              try{await navigator.clipboard.writeText(code.value);copy.textContent='Copied';}
              catch{code.select();}
            };
            actions.replaceChildren(code,copy);
            $('terms').textContent='Consent verified. Your receipt is ready.';
            disabledPayment();
            result.textContent='Send only this receipt privately to the NFTree administrator before '+new Date(policy.until).toLocaleTimeString()+'. No enrollment or payment occurred.';
          }catch{finish('Consent could not be verified. No enrollment occurred.');}
        };
      }
    } catch {finish('Could not verify eligibility. No changes made.');}
  }
  if(account) return select(account.walletName);
  const names=sdk?.availableWalletNames()??[];
  if(!names.length)return finish('Open NFTree.net in a Sui wallet browser or enable a wallet extension.');
  for(const name of names){
    const connect=ui('button','Connect '+name);
    connect.onclick=()=>select(name);
    actions.append(connect);
  }
  disabledPayment();
}

function previewCheckout(item = null) {
  stopBuyerReview();
  generation++;
  $('preview').replaceChildren(...(item ? [artwork(item,true)] : []));
  $('channel').textContent = item ? 'NFTree.net · Opening soon' : 'Example only · Sui';
  $('title').textContent = item ? item.name : 'Official checkout';
  $('result').textContent = '';
  $('terms').textContent = item ? 'Preview only. An eligible referral comes out of the price. No funds or NFTs will move.' : 'The referral comes out of the sale price. Network gas is separate. This example uses no wallet or listing.';
  const toggle = ui('input');
  toggle.type = 'checkbox';
  toggle.checked = true;
  const label = ui('label');
  label.append(toggle,'Example with a 4% referral');
  $('actions').replaceChildren(label);
  if(item){
    const check=ui('button','Check my eligibility');
    check.onclick=()=>buyerPanel(item);
    $('actions').append(check);
  }
  disabledPayment();
  toggle.onchange = () => {
    $('summary').replaceChildren();
    breakdown(item?.price ?? poolPrice,toggle.checked);
  };
  toggle.onchange();
  if (!$('detail').open) $('detail').showModal();
}

let expiryTimer;
// Only signed official reviews reach this path. No transaction can be
// signed or submitted here. The wallet reconstructs a draft from local pins.
function offerAuthorization(connected,quote,current) {
  if (!wallet()?.canReviewOrder?.()) return;
  const request = ui('button','Request unsigned purchase draft');
  $('actions').append(request);
  request.onclick = async () => {
    request.disabled = true;
    const fresh = () => current() && quote.expires>Date.now();
    try {
      if (!fresh()) return;
      $('result').textContent = 'Confirm the exact order terms in your wallet. This message cannot move funds.';
      const {signature} = await wallet().signReferralClaim({...connected,message:orderConsent(quote)});
      if (!fresh()) return;
      const response = await official({action:'authorizeOrder',wallet:connected.accountAddress,nonce:quote.nonce,signature});
      if (!fresh()) return;
      if (response.payments!==false) throw Error('Unexpected response');
      const draft = await wallet().preparePrimaryOrder(connected.accountAddress,quote,response.envelope);
      if (!fresh()) return;
      if (draft.sender!==connected.accountAddress) throw Error('Wrong buyer');
      $('result').textContent = 'Both authorizations verified. No payment was signed or sent.';
    } catch {
      if (fresh()) $('result').textContent = 'No payment sent. Reopen the listing for a new review.';
    }
  };
}

function officialReview(item) {
  const version = ++generation;
  clearTimeout(expiryTimer);
  const connected = account;
  const current = () => generation === version && connected === account && $('detail').open;
  const buyer = connected?.accountAddress;
  $('summary').replaceChildren();
  $('actions').replaceChildren();
  $('result').textContent = '';
  row('Official price',money(item.price));
  row('NFT object',item.id);
  $('terms').textContent = 'Check your referral and payout breakdown with a personal message. No purchase, transfer or gas charge.';
  if (!validWallet(buyer)) {
    const connect = ui('button','Connect wallet to review');
    connect.onclick = () => chooseWallet(item);
    $('actions').append(connect);
    disabledPayment();
    return;
  }
  row('Buyer',short(buyer));
  const button = ui('button','Verify with wallet');
  $('actions').append(button);
  disabledPayment();
  button.onclick = async () => {
    button.disabled = true;
    try {
      $('result').textContent = 'Checking the listing…';
      const challenge = await official({action:'challenge',purpose:'review',wallet:buyer,selection:selection(item)});
      if (!current()) return;
      checkChallenge(item,buyer,challenge);
      $('result').textContent = 'Review the personal message in your wallet.';
      const {signature} = await wallet().signReferralClaim({...connected,message:proofText(challenge)});
      if (!current()) return;
      $('result').textContent = 'Checking referral and payout amounts…';
      const response = await official({action:'verify',wallet:buyer,nonce:challenge.nonce,signature});
      if (!current()) return;
      const quote = await checkReview(item,buyer,challenge,response);
      if (!current()) return;
      const referred = quote.recipient !== null;
      $('summary').replaceChildren();
      row('Buyer',short(buyer));
      row(quote.permanent ? 'Permanent referrer' : 'Referrer',referred ? short(quote.recipient) : 'Direct purchase');
      breakdown(quote.price,referred);
      const details = ui('details');
      details.append(ui('summary','Verify addresses and listing'));
      const names = ['Tree Treasury','Tree Fund donation','Referral','Developer 1','Developer 2'];
      for (const [name,value] of [['Buyer',buyer],['NFT object',item.id],['Listing',quote.listing],
        ['Revision',quote.revision],['Market',quote.market]]) details.append(ui('p',name+' · '+value));
      for (const leg of quote.legs) details.append(ui('p',names[leg.leg]+' · '+money(leg.amount)+' · '+leg.address));
      $('actions').replaceChildren(details);
      offerAuthorization(connected,quote,current);
      disabledPayment();
      $('terms').textContent = 'No payment has been made. Network gas would be separate.';
      $('result').textContent = 'Review expires at '+new Date(quote.expires).toLocaleTimeString()+'.';
      expiryTimer = setTimeout(()=>{
        if (!current()) return;
        officialReview(item);
        $('result').textContent = 'Review expired. Verify again to refresh the price and referral.';
      },Math.max(0,quote.expires-Date.now()));
    } catch {
      if (!current()) return;
      button.disabled = false;
      $('result').textContent = 'Review incomplete. No payment occurred. Try again or refresh the marketplace.';
    }
  };
}
function review(item) {
  if (item.previewOnly) return previewCheckout(item);
  $('detail').showModal();
  $('preview').replaceChildren(artwork(item,true));
  $('title').textContent = item.name;
  $('channel').textContent = names[item.source]+' · '+item.rarity;
  $('summary').replaceChildren();
  $('actions').replaceChildren();
  $('result').textContent = '';
  if (item.source === 'official') return officialReview(item);
  row('Object ID',item.id);
  if (item.source === 'external') {
    row('Listed by',item.owner || 'Unavailable');
    row('Asking price',money(item.price));
    $('terms').textContent = 'External sale • no referral. Confirm ownership, royalties, fees and availability on TradePort.';
    const link = ui('a','Buy on TradePort ↗','action');
    link.dataset.price = item.price;
    link.href = tradeportLink({ nftree:true,id:item.id });
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    $('actions').append(link);
    return;
  }
}

function card(item) {
  const button = ui('button',null,'card');
  const meta = ui('div',null,'meta');
  const top = ui('div',null,'row');
  const rarity = ui('small',item.rarity);
  rarity.style.color = rarityStyle(item.rarity)?.color ?? '#c0cdd4';
  top.append(ui('span',names[item.source],'sourceBadge '+item.source),rarity);
  const bottom = ui('div',null,'row');
  bottom.append(ui('strong',money(item.price)),ui('span',item.previewOnly ? 'Preview →' : item.source === 'external' ? 'Details ↗' : 'Checkout →'));
  meta.append(top,ui('b',item.name),bottom);
  if (item.previewOnly) meta.append(ui('small','Opening soon'));
  button.append(artwork(item),meta);
  button.onclick = () => { $('detail').dataset.id = item.id; review(item); };
  return button;
}

function render() {
  const query = $('search').value.toLowerCase().trim().replace(/^#/,'');
  const price = $('max').value;
  const valid = /^\d+(\.\d{0,9})?$/.test(price);
  const [whole, fraction=''] = price.split('.');
  const max = valid ? BigInt(whole+fraction.padEnd(9,'0')) : null;
  const filtered = catalogs[view].filter(x => (!query || (x.name+' '+x.number).toLowerCase().includes(query))
    && (!$('rarity').value || x.rarity === $('rarity').value)
    && (max === null || BigInt(x.price) <= max));
  const sort = $('order').value;
  if (sort === 'number') filtered.sort((a,b)=>Number(a.number)-Number(b.number));
  if (sort === 'low' || sort === 'high') filtered.sort((a,b)=>
    (sort === 'low' ? 1 : -1)*Number(BigInt(a.price)-BigInt(b.price)));
  const pending = availability[view] === 'loading';
  const failed = availability[view] === 'failed';
  $('count').textContent = price && !valid ? 'Use up to 9 decimal places.' :
    pending ? 'Loading listings…' : failed ? 'Listings unavailable' :
    filtered.length.toLocaleString()+' listing'+(filtered.length===1?'':'s');
  $('source').hidden = view !== 'official';
  $('externalInfo').hidden = view !== 'external';
  $('feedStatus').textContent = !failed ? (view === 'external' ? lastCheck : '') : view === 'external'
    ? 'The TradePort feed is unavailable. Use the collection link above to browse directly.'
    : 'NFTree.net listings are temporarily unavailable.';
  $('retryFeed').hidden = !failed;
  $('grid').replaceChildren(...filtered.slice(0,limit).map(card));
  if (!filtered.length && !pending && !failed) {
    const available = catalogs[view].length;
    $('grid').append(ui('p',available ? 'No matching listings. Try clearing the filters.' :
      'No active listings on '+names[view]+'.','empty'));
  }
  $('more').hidden = limit >= filtered.length;
}

async function start() {
  if (location.origin !== origin) {
    document.body.textContent = 'Marketplace access is restricted to https://nftree.net.';
    return;
  }
  const sdk = document.createElement('script');
  $('wallet').disabled = true;
  sdk.onload = () => { $('wallet').disabled = false; };
  sdk.src = '/assets/nftree-wallet-mint.js';
  sdk.onerror = () => { $('notice').textContent = 'Wallet connection unavailable.'; };
  document.head.append(sdk);
  $('wallet').onclick = () => chooseWallet();
  $('previewCheckout').onclick = () => previewCheckout();
  window.addEventListener('pagehide',()=>{ generation++; $('detail').close(); $('picker').close(); });
  $('detail').onclose = () => {
    if ($('detail').open) return;
    stopBuyerReview();
    generation++;
    clearTimeout(expiryTimer);
    for (const id of ['preview','summary','actions','result']) $(id).replaceChildren();
  };
  const update = () => { limit = 16; render(); };
  for (const id of ['search','max','order','rarity']) $(id).oninput = update;
  const showPeer = peer => {
    $('market').hidden = peer;
    $('peerSales').hidden = !peer;
    $('activity').hidden = peer;
  };
  for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => {
    showPeer(button.dataset.view === 'community');
    window.scrollTo(0,0);
  };
  const tabs = document.querySelectorAll('button[data-source]');
  for (const button of document.querySelectorAll('[data-browse]')) button.onclick = () => {
    showPeer(false);
    const tab = [...tabs].find(t=>t.dataset.source===button.dataset.browse);
    tab.click();
    tab.focus({preventScroll:true});
    tab.parentElement.scrollIntoView({block:'start'});
  };
  for (const tab of tabs) tab.onclick = () => {
    if (view === tab.dataset.source) return;
    view = tab.dataset.source;
    const route = new URL(location.href);
    route.searchParams.set('source',view);
    route.hash = '';
    history.replaceState(history.state,'',route);
    for (const other of tabs) other.setAttribute('aria-pressed',String(other === tab));
    refreshOptions();
    $('clear').click();
    if (availability[view] === 'idle' || (view === 'external' && Date.now()-lastRead >= 300000)) load(view);
  };
  $('clear').onclick = () => {
    for (const id of ['search','max','rarity']) $(id).value = '';
    $('order').value = 'default';
    update();
  };
  $('more').onclick = () => { limit += 16; render(); };
  const get = async path => {
    const result = await fetch('/api/nftree-'+path,{ signal:AbortSignal.timeout(16000) });
    if (!result.ok) throw Error('Feed unavailable');
    return result.json();
  };
  get('sale-pools').then(pool => {
    $('stock').textContent = pool.totalAvailable.toLocaleString()+' available · '+money(pool.mintPriceMist);
  }).catch(()=>{ $('stock').textContent = 'Pool inventory unavailable'; });
  let lastRead = 0;
  async function load(source) {
    if (availability[source] === 'loading') return;
    availability[source] = 'loading';
    render();
    try {
      if (source === 'official') {
        const offers = catalogRows(await official({action:'official'}));
        if (!offers.length) offers.push(await pausedListing());
        catalogs.official = offers.map(x=>({...x,source,name:'NFTree #'+x.number,
          image:media(x.image),rarity:x.rarity || 'Unranked'}));
      } else {
        const feed = await readTradePort();
        lastRead = Date.now();
        lastCheck = 'Checked on Sui · '+new Date(feed.fetchedAt).toLocaleString();
        if (!Array.isArray(feed.listings)) throw Error('Invalid listings');
        catalogs.external = feed.listings.filter(x => /^0x[a-f0-9]{64}$/.test(x?.nftObjectId)
          && /^\d+$/.test(x.priceMist)).map(x => ({source,id:x.nftObjectId,
          number:x.nftreeNumber,name:x.name || 'NFTree #'+x.nftreeNumber,
          owner:x.owner,image:media(x.imageUrl),rarity:x.rarity || 'Unranked',price:x.priceMist}));
      }
      availability[source] = 'ready';
    } catch {
      availability[source] = 'failed';
      catalogs[source] = [];
      if (source === 'external') lastCheck = '';
    }
    if (source === 'external' && $('detail').open) {
      const selected = $('detail').dataset.id;
      const old = $('actions').querySelector('a');
      if (old && !catalogs.external.some(x=>x.id===selected && x.price===old.dataset.price)) {
        $('actions').replaceChildren();
        $('result').textContent = 'This listing changed or could not be verified. Close and refresh before continuing.';
      }
    }
    if (view === source) {
      refreshOptions();
      render();
    }
  }
  function refreshOptions() {
    const rarity = $('rarity'), selected = rarity.value;
    const options = new Set(catalogs[view].map(x=>x.rarity));
    rarity.replaceChildren(new Option('All rarities',''));
    for (const value of options) rarity.add(new Option(value,value));
    if (options.has(selected)) rarity.value = selected;
  }
  $('retryFeed').onclick = () => {
    if (availability[view] === 'failed') load(view);
  };
  for (const tab of tabs) tab.setAttribute('aria-pressed',String(tab.dataset.source === view));
  load(view);
  watchTradePort(()=>view==='external' && !$('market').hidden && Date.now()-lastRead>30000,()=>load('external'));
  presentAccount();
}

start().catch(error => { $('notice').textContent = error.message; });
