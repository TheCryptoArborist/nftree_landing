import {tradeportLink,marketLabel,compareArt} from '/grove-market.js';
import {initSend,openSend,resetSend} from '/nftree-send.js';
import {artworkLink,shareMessage,socialLinks} from '/social-sharing.js';
import {normalizeName,resolveGalleryName} from '/suins-names.js';
import {resetCollector,loadCollector,initCollector,collectorIdentity} from "/collector-profile.js";
import {openArtworkCard,initArtworkCards} from "/artwork-cards.js";
import {emptyProfile} from "/collector-protocol.js";
import { sharedGallery, galleryLink, layouts } from "/grove-sharing.js";
import { artwork } from "/grove-media.js";
const root = document.documentElement.classList.contains('grove-route') ? document.querySelector('#myGrove') : null;
const $ = (id) => document.getElementById(id);
const shared = sharedGallery(location.pathname);
let nameLookup;
let owner = '', items = [], request, sequence = 0, visibleCount = 24, selectedId = '', focusBeforeDialog;
const preferences = () => {
  if (shared) return {layout:layouts.includes(new URL(location.href).searchParams.get("layout")) ? new URL(location.href).searchParams.get("layout") : "gallery",hidden:[]};
  try {
    const value = JSON.parse(localStorage.getItem(`nftree.grove.${owner}`) || '{}');
    return { layout: ['gallery', 'spotlight', 'mosaic', 'rarity'].includes(value?.layout) ? value.layout : 'gallery', featured: typeof value?.featured === 'string' ? value.featured : '', hidden: Array.isArray(value?.hidden) ? value.hidden.filter(x => typeof x === 'string') : [] };
  } catch { return {}; }
};
let prefs = {}, curation = emptyProfile();
let galleryItems = [], viewerItems = [], viewerIndex = 0, swipeStart = null;
function savePreferences() { if (shared) return; try { localStorage.setItem(`nftree.grove.${owner}`, JSON.stringify(prefs)); } catch {} }
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const rarityRank = item => ({common:0, rare:1, epic:2, legendary:3, mythic:4, 'one of one':5})[String(item.rarity || '').toLowerCase()] ?? -1;
function card(item) {
  const button = el('button', '', `grove-card ${item.nftree ? 'grove-tree' : 'grove-other'}`);
  button.dataset.itemId = item.id;
  if (item.nftree) button.dataset.rarityRank = rarityRank(item);
  button.type = 'button'; button.setAttribute('aria-label', `View ${item.name}`);
  button.append(artwork(item));
  const caption = el('div', '', 'grove-caption');
  caption.append(el('strong', item.name), el('span', item.nftree ? item.rarity : item.collection));
  if (item.listed) caption.append(el('small', marketLabel(item), 'grove-badge'));
  else if (item.kiosk) caption.append(el('small', 'In kiosk', 'grove-badge'));
  if (prefs.featured === item.id) caption.append(el('small', 'Featured', 'grove-badge'));
  button.append(caption); button.addEventListener('click', () => openDetail(item));
  return button;
}
function pauseDetail() { $('groveDetailArt').querySelectorAll('video').forEach(video => video.pause()); }
function closeDetail() {
  pauseDetail(); swipeStart = null;
  document.documentElement.classList.remove('grove-viewer-open');
  $('groveDetail').close();
}
function updateSocial(){
 $('groveSocial').hidden=!owner;if(!owner)return;
 const links=socialLinks(galleryLink(normalizeName(collectorIdentity())||shared?.name||owner,prefs.layout),shareMessage());
 $('groveShareX').href=links.x;$('groveShareTelegram').href=links.telegram;
}
function showArtwork(index) {
  if (index < 0 || index >= viewerItems.length) return;
  pauseDetail(); swipeStart = null;
  viewerIndex = index;
  const item = viewerItems[index]; selectedId = item.id;
  $('groveDetailArt').replaceChildren(artwork(item, true));
  $('groveDetailTitle').textContent = item.name;
  $('artworkSocial').hidden=!item.nftree;$('artworkShareStatus').textContent='';$('artworkShareLink').hidden=true;
  if(item.nftree){const link=artworkLink(owner,item.id),links=socialLinks(link,shareMessage(item));$('artworkShareX').href=links.x;$('artworkShareTelegram').href=links.telegram;$('artworkShareLink').value=link;}
  $('grovePosition').textContent = `Artwork ${index + 1} of ${viewerItems.length}`;
  $('grovePrevious').disabled = index === 0;
  $('groveNext').disabled = index === viewerItems.length - 1;
  if (document.activeElement === $('groveNext') && $('groveNext').disabled && viewerItems.length > 1) $('grovePrevious').focus();
  if (document.activeElement === $('grovePrevious') && $('grovePrevious').disabled && viewerItems.length > 1) $('groveNext').focus();
  $('groveDetailMeta').textContent = [item.collection, item.rarity, item.listed ? marketLabel(item) : item.kiosk ? 'Held in kiosk' : 'Held in wallet'].filter(Boolean).join(' · ');
  $('groveDescription').textContent = item.description;
  $('groveMarket').textContent = marketLabel(item);
  $('groveMarketNote').textContent = item.market?.checkedAt
    ? `Checked on Sui ${new Date(item.market.checkedAt).toLocaleString()}. Kiosk asking price only; fees and availability are confirmed on TradePort.${item.market.status === 'restricted' ? ' This listing uses restricted purchasing; check TradePort for availability.' : ''}`
    : 'Marketplace availability is confirmed on TradePort.';
  $('groveTraits').replaceChildren(...(item.traits || []).map(trait => { const box=el('div');box.append(el('dt',trait.name),el('dd',trait.value));return box; }));
  $('groveTraitsNote').textContent = item.nftree ? 'Traits supplied by the NFTree collection on Sui.' : 'Additional traits are not available for this collection.';
  $('groveObjectId').textContent = item.id;
  const marketUrl=tradeportLink(item);$('groveTradeport').hidden=!marketUrl;if(marketUrl)$('groveTradeport').href=marketUrl;
  $('groveExplorer').href = `https://suiscan.xyz/mainnet/object/${encodeURIComponent(item.id)}`;
  $('groveArtworkCard').hidden = !item.nftree;
  $('groveSend').hidden=!!shared||!item.nftree||!!item.kiosk||!!item.listed;
  $('groveSendReason').hidden=!!shared||!item.nftree||(!item.kiosk&&!item.listed);$('groveSendReason').textContent='This NFTree is held in a kiosk or listed for sale. This send flow supports only NFTrees held directly in your wallet.';
  $('groveFeature').hidden = !!shared || !item.nftree;
  $('groveFeature').textContent = prefs.featured === item.id ? 'Remove from featured' : 'Feature this NFTree';
  $('groveHolderLinks').hidden = !!shared || !item.nftree;
  $('groveDetails').scrollTop = 0;
}
function openDetail(item) {
  focusBeforeDialog = document.activeElement;
  viewerItems = galleryItems.slice();
  const index = viewerItems.findIndex(x => x.id === item.id);
  if (index < 0) return;
  $('groveDetails').open = false;
  showArtwork(index);
  document.documentElement.classList.add('grove-viewer-open');
  $('groveDetail').showModal();
  $('groveClose').focus();
}
function fillCollections() {
  const select = $('groveCollection'); select.replaceChildren(new Option('All collections', ''));
  const groups = new Map(items.filter(x => !x.nftree).map(x => [x.type, x.collection]));
  for (const [type, name] of groups) select.add(new Option(name, type));
  const controls = $('groveCollectionChoices'); controls.replaceChildren();
  for (const [type, name] of groups) {
    const label = el('label'), input = el('input'); input.type = 'checkbox'; input.checked = !(prefs.hidden || []).includes(type);
    input.addEventListener('change', () => {
      const hidden = new Set(prefs.hidden || []); input.checked ? hidden.delete(type) : hidden.add(type);
      prefs.hidden = [...hidden]; savePreferences(); visibleCount = 24; render();
    });
    label.append(input, document.createTextNode(name)); controls.append(label);
  }
  $('groveManage').hidden = !groups.size;
}
function applyLayout() {
  const layout = prefs.layout || 'gallery';
  root.dataset.layout = layout;
  root.querySelectorAll('[data-grove-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.groveLayout === layout)));
}
function render() {
  updateSocial();
  applyLayout();
  const query = $('groveSearch').value.trim().toLowerCase(), rarity = $('groveRarity').value, collection = $('groveCollection').value;
  const status = $('groveListingFilter').value;
  const matches = x => `${x.name} ${x.rarity} ${x.collection}`.toLowerCase().includes(query) && (!status || (status==='unlisted' ? ['wallet','unlisted'].includes(x.market?.status) : x.market?.status===status));
  const trees = items.filter(x => x.nftree && matches(x) && (!rarity || x.rarity.toLowerCase() === rarity));
  trees.sort(compareArt($('groveSort').value, prefs.layout));
  const showcase = curation.showcase.map(id=>trees.find(x=>x.id===id)).filter(Boolean);
  $('collectorShowcase').hidden = !showcase.length;
  $('collectorShowcaseArt').replaceChildren(...showcase.map(card));
  const featured = trees.filter(x=>!showcase.includes(x)).find(x => x.id === prefs.featured);
  $('groveFeatured').replaceChildren(); $('groveFeatured').hidden = !featured;
  if (featured) $('groveFeatured').append(el('p', 'YOUR CENTERPIECE', 'grove-eyebrow'), card(featured));
  $('groveTrees').replaceChildren(...trees.filter(x => x !== featured && !showcase.includes(x)).slice(0, visibleCount).map(card));
  const others = items.filter(x => !x.nftree && matches(x) && (!collection || x.type === collection) && !(prefs.hidden || []).includes(x.type));
  $('groveOthers').replaceChildren(...others.slice(0, visibleCount).map(card));
  galleryItems = [...showcase, ...(featured ? [featured] : []), ...trees.filter(x => x !== featured && !showcase.includes(x)), ...others];
  $('groveTreeCount').textContent = `${trees.length} NFTree${trees.length === 1 ? '' : 's'}`;
  $('groveOtherCount').textContent = `${others.length} artwork${others.length === 1 ? '' : 's'}`;
  $('groveTreesEmpty').hidden = !owner || trees.length > 0;
  $('groveTreesEmpty').textContent = items.some(x=>x.nftree) ? 'No NFTrees match these filters.' : 'No NFTrees found in the items loaded.';
  $('groveOthersEmpty').hidden = !owner || others.length > 0;
  $('groveMore').hidden = trees.length <= visibleCount && others.length <= visibleCount;
}
export async function setGroveWallet(address, force = false) {
  if (!root) return;
  if (shared?.invalid) { $('groveConnect').hidden = true; $('groveStatus').textContent = 'This gallery link has an invalid wallet address or SuiNS name. Check the link or open My NFTrees.'; return; }
  if(shared?.name && (!shared.address || force)){
    $('groveConnect').hidden=true;$('groveRefresh').hidden=false;$('groveStatus').textContent='Resolving '+shared.name+'…';
    try{nameLookup ||= resolveGalleryName(shared.name);const resolved=await nameLookup;shared.address=resolved.address;}
    catch(error){$('groveStatus').textContent=error.message;return;}
    finally{nameLookup=null;}
  }
  address = shared ? shared.address : address;
  if (!force && owner === address) return;
  if(owner!==(address||''))resetSend();
  owner = address || ''; resetCollector(owner,!!shared); curation=emptyProfile(); const current = ++sequence; request?.abort(); request = new AbortController();
  $('groveShareHelp').hidden = true;
  items = []; prefs = preferences(); visibleCount = 24;
  if ($('groveDetail').open) closeDetail();
  $('groveSearch').value = ''; $('groveRarity').value = ''; $('groveSort').value='layout'; $('groveListingFilter').value=''; fillCollections(); render();
  $('groveConnect').hidden = !!shared || !!owner; $('groveShare').hidden = !owner; $('groveRefresh').hidden = !owner;
  $('groveContents').hidden = true; $('groveWarning').hidden = true;
  const community = $('groveCommunity');
  community.href='https://tree-token.xyz/community/';
  community.hidden = !owner || !!shared;
  community.textContent = 'TREE Community →';
  if(owner){
    let member, official;
    const paint = ()=>{
      if(current!==sequence)return;
      if(member)community.href='https://tree-token.xyz/community/?member='+owner;
      community.hidden=!!shared && !member && !official;
      community.textContent=[member?'TREE member · '+member.nickname:'',member?.founding?'Founding Member':'',member?.holder?'TREE holder':'',official?'✓ '+official:''].filter(Boolean).join(' · ') || 'Join TREE Community →';
      if(member?.avatar){
        const photo=document.createElement('img');
        photo.src='/api/nftree-artwork?id='+member.avatar;
        photo.alt='';photo.width=photo.height=28;photo.style.cssText='border-radius:50%;vertical-align:middle;margin-right:6px';
        photo.onerror=()=>photo.remove();community.prepend(photo);
      }
    };
    const read=async path=>{
      const response=await fetch('/.netlify/functions/'+path,{signal:request.signal});
      if(!response.ok)throw Error();
      return response.json();
    };
    read('tree-members?owner='+owner).then(data=>{member=data.member;paint()}).catch(()=>{});
    read('tree-community').then(data=>{official=data.members.find(row=>row.address===owner)?.name;paint()}).catch(()=>{});
  }
  $('groveOwner').hidden = !owner;
  $('groveOwner').textContent = owner ? `${owner.slice(0, 8)}…${owner.slice(-6)} · Sui mainnet` : '';
  $('groveStatus').textContent = owner ? (shared ? 'Finding this collection’s NFTrees…' : 'Finding your artwork in your wallet and kiosks…') : 'Connect your Sui wallet to step inside. No transaction or signature is needed to view your art.';
  root.setAttribute('aria-busy', owner ? 'true' : 'false');
  if (!owner) return;
  try {
    const response = await fetch(`/api/nftree-grove?owner=${encodeURIComponent(owner)}`, {signal:request.signal});
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Unable to load your artwork.');
    if (current !== sequence) return;
    items = shared ? data.items.filter(x => x.nftree) : data.items; fillCollections(); render(); $('groveContents').hidden = false;
    loadCollector(owner,items,!!shared,profile=>{
      if(current!==sequence)return;curation=profile;
      if(!shared || !new URL(location.href).searchParams.has('layout'))prefs.layout=profile.layout;
      render();
    });
    $('groveStatus').textContent = `${items.length} artworks loaded. Select a frame to take a closer look.`;
    const requestedArt=new URL(location.href).searchParams.get('art');
    if(shared&&requestedArt){const selected=items.find(x=>x.id===requestedArt&&x.nftree);if(selected)openDetail(selected);else $('groveStatus').textContent='This artwork is not currently in this wallet. Explore the collection below.';}
    if (data.warnings?.length) { $('groveWarning').hidden = false; $('groveWarning').textContent = data.warnings.join(' '); }
  } catch (error) {
    if (current !== sequence || error.name === 'AbortError') return;
    $('groveStatus').textContent = 'We couldn’t load your collection. Use Refresh to try again.';
  } finally { if (current === sequence) root.setAttribute('aria-busy','false'); }
}
if (root) {
  initCollector();initArtworkCards();initSend();
  $('groveToolsOpen').addEventListener('click',()=>$('groveToolsDialog').showModal());
  $('groveToolsClose').addEventListener('click',()=>$('groveToolsDialog').close());
  for(const id of ['collectorEdit','groveRefresh'])$(id).addEventListener('click',()=>$('groveToolsDialog').close(),{capture:true});
  $('collectorSearchForm').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.submitter;button.disabled=true;$('collectorSearchStatus').textContent='Finding this collector…';
    try{const result=await resolveGalleryName($('collectorSearchInput').value);location.assign(galleryLink(result.name,'gallery',location.origin));}
    catch(error){$('collectorSearchStatus').textContent=error.message;}
    finally{button.disabled=false;}
  });
  $('collectorCard').addEventListener('click',()=>openArtworkCard({owner,items:[...galleryItems.filter(x=>x.nftree),...items.filter(x=>x.nftree&&!galleryItems.includes(x))],name:collectorIdentity()}));
  $('groveSend').addEventListener('click',()=>{const item=items.find(x=>x.id===selectedId);if(shared||!item?.nftree||item.kiosk||item.listed)return;closeDetail();openSend({owner,item,onConfirmed:()=>setGroveWallet(owner,true)});});
  $('groveArtworkCard').addEventListener('click',()=>{const item=items.find(x=>x.id===selectedId);if(item?.nftree)openArtworkCard({owner,items:[item],name:collectorIdentity()});});
  root.querySelectorAll('[data-grove-layout]').forEach(button => button.addEventListener('click', () => {
    prefs.layout = button.dataset.groveLayout; savePreferences(); render();
  }));
  const skip = document.querySelector('.skip-link');
  if (skip) { skip.href = '#myGrove'; skip.textContent = 'Skip to My NFTrees'; }
  if (shared) {
    document.querySelector('.grove-title-my').textContent = 'Shared';
    document.title = 'Shared NFTree collection | NFTree';
    $('grovePublicNotice').hidden = false;
    $('groveOwnLink').hidden = false;
    document.querySelector('.grove-rest').hidden = true;
    document.querySelector('.grove-layout-picker p').textContent = 'Choose a viewing layout. This does not change the owner’s gallery.';
    document.querySelector('.grove-section-heading h2').textContent = 'This collection’s NFTrees';
    document.querySelector('.grove-section-heading .grove-eyebrow').textContent = 'A COLLECTION TO EXPLORE';
    $('groveShare').textContent = 'Copy Link';
    setGroveWallet(shared.address);
  }
  $('groveShare').addEventListener('click', async () => {
    if (!owner) return;
    const url = galleryLink(normalizeName(collectorIdentity())||shared?.name||owner, prefs.layout);
    $('grovePermanentLink').href=galleryLink(owner,prefs.layout);
    $('groveShareUrl').value = url;
    $('groveShareHelp').hidden = false;
    try { await navigator.clipboard.writeText(url);$('groveShare').textContent='Copied!';setTimeout(()=>{$('groveShare').textContent='Copy Link';},2000); $('groveShareMessage').textContent = 'Link copied! Anyone can view these NFTrees without connecting a wallet.'; }
    catch { if(!$('groveToolsDialog').open)$('groveToolsDialog').showModal();$('groveShareMessage').textContent = 'Copy this link to share your NFTrees:'; $('groveShareUrl').focus(); $('groveShareUrl').select(); }
  });
  $('artworkCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('artworkShareLink').value);$('artworkShareStatus').textContent='Artwork link copied!';}catch{$('artworkShareLink').hidden=false;$('artworkShareLink').focus();$('artworkShareLink').select();$('artworkShareStatus').textContent='Select and copy your artwork link.';}});
  $('groveConnect').addEventListener('click', () => $('walletConnectButton').click());
  $('groveRefresh').addEventListener('click', () => setGroveWallet(owner, true));
  for (const id of ['groveSearch','groveRarity','groveCollection','groveSort','groveListingFilter']) $(id).addEventListener('input', () => { visibleCount=24; render(); });
  $('groveMore').addEventListener('click', () => { visibleCount+=24; render(); });
  $('groveClose').addEventListener('click', closeDetail);
  $('groveDetail').addEventListener('cancel', event => { event.preventDefault(); closeDetail(); });
  $('grovePrevious').addEventListener('click', () => showArtwork(viewerIndex - 1));
  $('groveNext').addEventListener('click', () => showArtwork(viewerIndex + 1));
  $('groveDetail').addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('video,input,select,textarea')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); showArtwork(viewerIndex + (event.key === 'ArrowRight' ? 1 : -1));
    }
  });
  const stage = $('groveDetailArt');
  stage.addEventListener('touchstart', event => {
    swipeStart = event.touches.length === 1 && !event.target.closest('video')
      ? {x:event.touches[0].clientX, y:event.touches[0].clientY, time:Date.now()} : null;
  }, {passive:true});
  stage.addEventListener('touchmove', event => { if (event.touches.length !== 1) swipeStart = null; }, {passive:true});
  stage.addEventListener('touchcancel', () => { swipeStart = null; }, {passive:true});
  stage.addEventListener('touchend', event => {
    const start = swipeStart; swipeStart = null;
    if (!start || event.touches.length || event.changedTouches.length !== 1) return;
    const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - start.time < 900)
      showArtwork(viewerIndex + (dx < 0 ? 1 : -1));
  }, {passive:true});
  $('groveDetail').addEventListener('close', () => {
    if ($('groveDetail').open) return;
    pauseDetail(); swipeStart = null; viewerItems = [];
    document.documentElement.classList.remove('grove-viewer-open');
    if (focusBeforeDialog?.isConnected) focusBeforeDialog.focus();
    else (Array.from(root.querySelectorAll('[data-item-id]')).find(card => card.dataset.itemId === selectedId) || $('groveSearch')).focus();
  });
  $('groveFeature').addEventListener('click', () => { prefs.featured = prefs.featured === selectedId ? '' : selectedId; savePreferences(); closeDetail(); render(); });
}
