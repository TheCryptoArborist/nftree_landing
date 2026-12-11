// Try another gateway only for the same content-addressed IPFS path.
export function artworkSources(value) {
  if (typeof value !== 'string') return [];
  let url;
  try { url = new URL(value); } catch { return []; }
  if (!['https:', 'http:'].includes(url.protocol)) return [];
  const result = [url.href];
  const match = url.pathname.match(/^\/ipfs\/((?:Qm[1-9A-HJ-NP-Za-km-z]{44}|bafy[a-z2-7]+|bafk[a-z2-7]+)(?:\/[^?#]*)?)$/);
  if (match) {
    for (const gateway of ['https://gateway.pinata.cloud/ipfs/', 'https://dweb.link/ipfs/']) result.push(gateway + match[1]);
  }
  return [...new Set(result)];
}
export function artwork(item, detail = false) {
  const wrap = document.createElement('div'); wrap.className = 'grove-art';
  const status = document.createElement('span'); status.className = 'grove-art-fallback'; status.textContent = 'Loading artwork…'; wrap.append(status);
  const sources = artworkSources(item.image);
  let index = 0, media, observer;
  function show(video = false) {
    media?.remove();
    if (index >= sources.length) { status.textContent = 'Artwork could not load'; return; }
    const url = sources[index];
    media = document.createElement(video ? 'video' : 'img');
    if (video) {
      media.muted = true; media.playsInline = true; media.loop = !detail; media.autoplay = !detail;
      media.controls = detail; media.preload = 'metadata'; media.setAttribute('aria-label', item.name);
      media.addEventListener('loadeddata', () => { status.hidden = true; }, {once:true});
    } else {
      media.alt = item.name; media.decoding = 'async'; media.referrerPolicy = 'no-referrer';
      media.addEventListener('load', () => { status.hidden = true; }, {once:true});
    }
    media.addEventListener('error', () => {
      if (!video) show(true);
      else { index++; show(false); }
    }, {once:true});
    wrap.append(media); media.src = url;
  }
  // Lazy-load both images and animations; keep failed-video attempts offscreen too.
  if (detail || typeof IntersectionObserver === 'undefined') show();
  else {
    observer = new IntersectionObserver(entries => { if (entries.some(x => x.isIntersecting)) { observer.disconnect(); show(); } }, {rootMargin:'250px'});
    observer.observe(wrap);
  }
  return wrap;
}
