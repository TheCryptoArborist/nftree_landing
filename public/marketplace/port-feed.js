// Restrict catalog media to content-addressed paths from approved hosts.
export function media(value) {
  try {
    const url = new URL(String(value).replace(/^ipfs:\/\//,'https://gateway.pinata.cloud/ipfs/'));
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:gateway\.pinata\.cloud|ipfs\.io|dweb\.link|[a-z0-9-]+\.mypinata\.cloud)$/.test(url.hostname)
        || !/^\/ipfs\/(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|baf[a-z2-7]+)(?:\/|$)/.test(url.pathname)) return '';
    return url.origin+url.pathname;
  } catch { return ''; }
}


export async function readTradePort(){
  const r = await fetch('/.netlify/functions/tradeport-inventory', {
    credentials:'omit', redirect:'error', signal:AbortSignal.timeout(48000)
  });
  if (!r.ok) throw Error('TradePort inventory unavailable');
  const feed = await r.json();
  if (!Array.isArray(feed.listings) || !Number.isSafeInteger(feed.checkpoint) ||
      !Number.isFinite(Date.parse(feed.fetchedAt))) throw Error('Invalid inventory');
  for (const x of feed.listings) {
    if (!/^0x[a-f0-9]{64}$/.test(x.nftObjectId) || !/^[1-9]\d*$/.test(x.priceMist) ||
        !Number.isSafeInteger(x.nftreeNumber)) throw Error('Invalid listing');
    x.imageUrl = media(x.imageUrl);
  }
  return feed;
}

// Only poll while this tab is visible and showing external inventory.
export function watchTradePort(active, refresh){
  const check = () => { if (!document.hidden && active()) refresh(); };
  setInterval(check, 300000);
  document.addEventListener('visibilitychange', check);
}
