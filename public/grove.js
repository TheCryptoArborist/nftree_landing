const root = document.documentElement.classList.contains('grove-route') ? document.querySelector('#myGrove') : null;
const $ = (id) => document.getElementById(id);
let owner = '', items = [], request, sequence = 0, visibleCount = 24, selectedId = '', focusBeforeDialog;
const preferences = () => {
  try {
    const value = JSON.parse(localStorage.getItem(`nftree.grove.${owner}`) || '{}');
    return { featured: typeof value?.featured === 'string' ? value.featured : '', hidden: Array.isArray(value?.hidden) ? value.hidden.filter(x => typeof x === 'string') : [] };
  } catch { return {}; }
};
let prefs = {};
function savePreferences() { try { localStorage.setItem(`nftree.grove.${owner}`, JSON.stringify(prefs)); } catch {} }
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
function image(item) {
  const wrap = el('div', '', 'grove-art');
  const fallback = el('span', 'Artwork unavailable', 'grove-art-fallback');
  wrap.append(fallback);
  if (item.image && /^https?:\/\//i.test(item.image)) {
    const img = el('img'); img.src = item.image; img.alt = item.name; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.addEventListener('load', () => { fallback.hidden = true; });
    img.addEventListener('error', () => { img.remove(); });
    wrap.append(img);
  }
  return wrap;
}
function card(item) {
  const button = el('button', '', `grove-card ${item.nftree ? 'grove-tree' : 'grove-other'}`);
  button.type = 'button'; button.setAttribute('aria-label', `View ${item.name}`);
  button.append(image(item));
  const caption = el('div', '', 'grove-caption');
  caption.append(el('strong', item.name), el('span', item.nftree ? item.rarity : item.collection));
  if (item.listed) caption.append(el('small', 'Listed for sale', 'grove-badge'));
  else if (item.kiosk) caption.append(el('small', 'In kiosk', 'grove-badge'));
  if (prefs.featured === item.id) caption.append(el('small', 'Featured', 'grove-badge'));
  button.append(caption); button.addEventListener('click', () => openDetail(item));
  return button;
}
function closeDetail() { $('groveDetail').close(); }
function openDetail(item) {
  selectedId = item.id; focusBeforeDialog = document.activeElement;
  $('groveDetailArt').replaceChildren(image(item));
  $('groveDetailTitle').textContent = item.name;
  $('groveDetailMeta').textContent = [item.collection, item.rarity, item.listed ? 'Listed for sale' : item.kiosk ? 'Held in kiosk' : 'Held in wallet'].filter(Boolean).join(' · ');
  $('groveDescription').textContent = item.description;
  $('groveExplorer').href = `https://suiscan.xyz/mainnet/object/${encodeURIComponent(item.id)}`;
  $('groveFeature').hidden = !item.nftree;
  $('groveFeature').textContent = prefs.featured === item.id ? 'Remove from featured' : 'Feature this NFTree';
  $('groveHolderLinks').hidden = !item.nftree;
  $('groveDetail').showModal();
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
function render() {
  const query = $('groveSearch').value.trim().toLowerCase(), rarity = $('groveRarity').value, collection = $('groveCollection').value;
  const matches = x => `${x.name} ${x.rarity} ${x.collection}`.toLowerCase().includes(query);
  const trees = items.filter(x => x.nftree && matches(x) && (!rarity || x.rarity.toLowerCase() === rarity));
  trees.sort((a,b) => a.name.localeCompare(b.name, undefined, {numeric:true}));
  const featured = trees.find(x => x.id === prefs.featured);
  $('groveFeatured').replaceChildren(); $('groveFeatured').hidden = !featured;
  if (featured) $('groveFeatured').append(el('p', 'YOUR CENTERPIECE', 'grove-eyebrow'), card(featured));
  $('groveTrees').replaceChildren(...trees.filter(x => x !== featured).slice(0, visibleCount).map(card));
  const others = items.filter(x => !x.nftree && matches(x) && (!collection || x.type === collection) && !(prefs.hidden || []).includes(x.type));
  $('groveOthers').replaceChildren(...others.slice(0, visibleCount).map(card));
  $('groveTreeCount').textContent = `${trees.length} NFTree${trees.length === 1 ? '' : 's'}`;
  $('groveOtherCount').textContent = `${others.length} artwork${others.length === 1 ? '' : 's'}`;
  $('groveTreesEmpty').hidden = !owner || trees.length > 0;
  $('groveTreesEmpty').textContent = items.some(x=>x.nftree) ? 'No NFTrees match these filters.' : 'No NFTrees found in the items loaded. Your next favorite could be waiting in the shop.';
  $('groveOthersEmpty').hidden = !owner || others.length > 0;
  $('groveMore').hidden = trees.length <= visibleCount && others.length <= visibleCount;
}
export async function setGroveWallet(address, force = false) {
  if (!root || (!force && owner === address)) return;
  owner = address || ''; const current = ++sequence; request?.abort(); request = new AbortController();
  items = []; prefs = preferences(); visibleCount = 24;
  if ($('groveDetail').open) closeDetail();
  $('groveSearch').value = ''; $('groveRarity').value = ''; fillCollections(); render();
  $('groveConnect').hidden = !!owner; $('groveRefresh').hidden = !owner;
  $('groveContents').hidden = true; $('groveWarning').hidden = true;
  $('groveOwner').textContent = owner ? `${owner.slice(0, 8)}…${owner.slice(-6)} · Sui mainnet` : 'Your wallet. Your artwork. Your own little forest.';
  $('groveStatus').textContent = owner ? 'Finding your artwork in your wallet and kiosks…' : 'Connect your Sui wallet to step inside. No transaction or signature is needed to view your art.';
  root.setAttribute('aria-busy', owner ? 'true' : 'false');
  if (!owner) return;
  try {
    const response = await fetch(`/api/nftree-grove?owner=${encodeURIComponent(owner)}`, {signal:request.signal});
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Unable to load your artwork.');
    if (current !== sequence) return;
    items = data.items; fillCollections(); render(); $('groveContents').hidden = false;
    $('groveStatus').textContent = `${items.length} artworks loaded. Select a frame to take a closer look.`;
    if (data.warnings?.length) { $('groveWarning').hidden = false; $('groveWarning').textContent = data.warnings.join(' '); }
  } catch (error) {
    if (current !== sequence || error.name === 'AbortError') return;
    $('groveStatus').textContent = 'We couldn’t load your collection. Use Refresh to try again.';
  } finally { if (current === sequence) root.setAttribute('aria-busy','false'); }
}
if (root) {
  const skip = document.querySelector('.skip-link');
  if (skip) { skip.href = '#myGrove'; skip.textContent = 'Skip to My Grove'; }
  $('groveConnect').addEventListener('click', () => $('walletConnectButton').click());
  $('groveRefresh').addEventListener('click', () => setGroveWallet(owner, true));
  for (const id of ['groveSearch','groveRarity','groveCollection']) $(id).addEventListener('input', () => { visibleCount=24; render(); });
  $('groveMore').addEventListener('click', () => { visibleCount+=24; render(); });
  $('groveClose').addEventListener('click', closeDetail);
  $('groveDetail').addEventListener('click', e => { if (e.target === $('groveDetail')) closeDetail(); });
  $('groveDetail').addEventListener('close', () => focusBeforeDialog?.focus());
  $('groveFeature').addEventListener('click', () => { prefs.featured = prefs.featured === selectedId ? '' : selectedId; savePreferences(); closeDetail(); render(); });
}
