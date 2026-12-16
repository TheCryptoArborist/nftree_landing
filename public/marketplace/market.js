import { SUI_NETWORK, proofText, validWallet, validCode, suiLinkSeed } from './protocol.js?v=3';
import { allocation, payouts } from './allocation.js';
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
let items = [], view = 'all', limit = 16;
const wallet = () => window.NFTreeWalletMint;
// Restrict catalog media to content-addressed paths from approved hosts.
function media(value) {
  try {
    const url = new URL(String(value).replace(/^ipfs:\/\//,'https://gateway.pinata.cloud/ipfs/'));
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:gateway\.pinata\.cloud|ipfs\.io|dweb\.link|[a-z0-9-]+\.mypinata\.cloud)$/.test(url.hostname)
        || !/^\/ipfs\/(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]+)(?:\/|$)/.test(url.pathname)) return '';
    return url.origin+url.pathname;
  } catch { return ''; }
}

const names = { official:'Official collection', external:'TradePort', community:'Community' };

function presentAccount() {
  window.dispatchEvent(new CustomEvent('nftree:account',{detail:account ?? null}));
  document.getElementById('inventoryAdmin')?.remove();
  if (account?.accountAddress === '0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4') {
    const link = ui('a','Inventory');
    link.id = 'inventoryAdmin';
    link.href = '/marketplace/admin/';
    document.querySelector('header nav').append(link);
  }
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

function chooseWallet() {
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
        resetAccount();
        account = { walletName:connected.walletName, accountAddress:connected.account };
        unsubscribe = wallet().onConnectedWalletChange(account, state => {
          if (!state.connected || state.account !== account?.accountAddress) resetAccount();
        });
        presentAccount();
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

function officialReview(item) {
  const version = ++generation;
  const connected = account;
  const current = () => generation === version && connected === account && $('detail').open;
  const buyer = connected?.accountAddress;
  row('Official price',money(item.price));
  $('terms').textContent = 'Check your confirmed referral and the full price split. Payments are disabled.';
  if (!validWallet(buyer)) {
    $('result').textContent = 'Close this window and connect a Sui wallet to review.';
    return;
  }
  const button = ui('button','Sign to view payout breakdown','action');
  $('actions').append(button);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const challenge = await official({action:'challenge',purpose:'review',wallet:buyer,selection:item});
      if (!current()) return;
      const matches = value => ['listing','revision','id','fixed','price'].every(k=>item[k]===value[k]);
      if (challenge.wallet !== buyer || challenge.purpose !== 'review' || !validCode(challenge.nonce) ||
          !validWallet(challenge.review.market) || !matches(challenge.review) ||
          !(Date.parse(challenge.expires) > Date.now())) throw Error('Listing changed.');
      const {signature} = await wallet().signReferralClaim({...connected,message:proofText(challenge)});
      if (!current()) return;
      const {order:quote,payments} = await official({action:'verify',wallet:buyer,nonce:challenge.nonce,signature});
      if (!current()) return;
      if (payments !== false || quote.nonce !== challenge.nonce || quote.buyer !== buyer ||
          quote.market !== challenge.review.market || !(quote.expires > Date.now()) ||
          !matches(quote) || quote.recipient === buyer ||
          JSON.stringify(payouts(item.price,quote.recipient)) !== JSON.stringify(quote.legs))
        throw Error('Listing or payout details changed.');
      if (quote.recipient) {
        const bytes = new TextEncoder().encode(suiLinkSeed(quote.recipient));
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
        if (Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('') !== quote.code ||
            !(Date.parse(quote.until)>Date.now())) throw Error('Referral changed or expired.');
      }
      if (!current()) return;
      const split = allocation(quote.price,!!quote.recipient);
      row('Tree Treasury',money(split.treasury));
      row('Tree Fund donation reserve',money(split.donation));
      row('Project dev fee',money(split.project));
      row('Referral commission',money(split.referral));
      row('Referrer',quote.recipient || 'None');
      button.remove();
      $('terms').textContent = 'Review only. No purchase or payment occurred.';
      $('result').textContent = 'Valid until '+new Date(quote.expires).toLocaleTimeString()+'.';
      setTimeout(()=>{
        if (current()) $('result').textContent = 'Review expired. Reopen the listing to refresh.';
      },Math.max(0,quote.expires-Date.now()));
    } catch {
      if (current()) $('result').textContent = 'Could not verify this sale. Refresh the marketplace to retry.';
    }
  };
}

function review(item) {
  $('detail').showModal();
  $('preview').replaceChildren(artwork(item,true));
  $('title').textContent = item.name;
  $('channel').textContent = names[item.source]+' · '+item.rarity;
  $('summary').replaceChildren();
  $('actions').replaceChildren();
  $('result').textContent = '';
  row('Object ID',item.id);
  if (item.source === 'official') return officialReview(item);
  if (item.source === 'external') {
    row('Listed by',item.owner || 'Unavailable');
    row('Asking price',money(item.price));
    $('terms').textContent = 'External sale • no referral. Confirm ownership, royalties, fees and availability on TradePort.';
    const link = ui('a','View on TradePort ↗','action');
    link.href = tradeportLink({ nftree:true,id:item.id });
    link.rel = 'noopener noreferrer';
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
  top.append(ui('small',names[item.source]),rarity);
  const bottom = ui('div',null,'row');
  bottom.append(ui('strong',money(item.price)),ui('span',item.source === 'external' ? 'Details ↗' : 'Review →'));
  meta.append(top,ui('b',item.name),bottom);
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
  const filtered = items.filter(x => (view === 'all' || x.source === view)
    && (!query || (x.name+' '+x.number).toLowerCase().includes(query))
    && (!$('rarity').value || x.rarity === $('rarity').value)
    && (max === null || BigInt(x.price) <= max));
  const sort = $('order').value;
  if (sort === 'number') filtered.sort((a,b)=>Number(a.number)-Number(b.number));
  if (sort === 'low' || sort === 'high') filtered.sort((a,b)=>
    (sort === 'low' ? 1 : -1)*Number(BigInt(a.price)-BigInt(b.price)));
  $('count').textContent = price && !valid ? 'Use up to 9 decimal places.' :
    filtered.length.toLocaleString()+' listing'+(filtered.length===1?'':'s');
  $('source').textContent = view === 'community'
    ? 'Holder listings are awaiting Kiosk integration. The creator royalty is 2.5%, with no extra marketplace fee or referral.'
    : view === 'official' ? 'Only verified project listings qualify for referrals. Legacy pools are separate.'
    : 'TradePort listings open externally and do not earn referrals.';
  $('grid').replaceChildren(...filtered.slice(0,limit).map(card));
  if (!filtered.length && view !== 'community') {
    const empty = view === 'official' && !items.some(x=>x.source === view)
      ? 'Individually priced, project-owned NFTrees will appear here once direct listings open.' : 'No matching listings. Try clearing the filters.';
    $('grid').append(ui('p',empty,'empty'));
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
  $('wallet').onclick = chooseWallet;
  $('detail').onclose = () => { generation++; $('preview').replaceChildren(); };
  const update = () => { limit = 16; render(); };
  for (const id of ['search','max','order','rarity']) $(id).oninput = update;
  for (const tab of document.querySelectorAll('[data-view]')) tab.onclick = () => {
    view = tab.dataset.view;
    for (const other of document.querySelectorAll('[data-view]')) other.setAttribute('aria-pressed',String(other === tab));
    update();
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
  try {
    const {offers} = await official({action:'official'});
    for (const x of offers) items.push({...x,source:'official',name:'NFTree #'+x.number,
      image:media(x.image),rarity:x.rarity || 'Unranked'});
  } catch { $('notice').textContent = 'Official inventory unavailable.'; }
  try {
    const external = await get('listings');
    const seen = new Set(items.map(x=>x.id));
    for (const x of external.listings) {
      if (seen.has(x.nftObjectId) || !/^0x[a-f0-9]{64}$/i.test(x.nftObjectId) || !/^\d+$/.test(x.priceMist)) continue;
      seen.add(x.nftObjectId);
      items.push({ source:'external',id:x.nftObjectId, number:x.nftreeNumber, name:x.name,
        owner:x.owner, image:media(x.imageUrl), rarity:x.rarity || 'Unranked', price:x.priceMist });
    }
  } catch { $('notice').textContent = 'TradePort inventory unavailable.'; }
  for (const rarity of new Set(items.map(x=>x.rarity))) $('rarity').add(new Option(rarity,rarity));
  render();
  presentAccount();
}

start().catch(error => { $('notice').textContent = error.message; });
