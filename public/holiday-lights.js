// One-time 2026 season: December 31, 11:59 p.m. America/Chicago (UTC-06:00).
const endsAt = Date.parse('2026-12-31T23:59:00-06:00');
let timer;
const wordmark = document.querySelector('.grove-title-art');
const regularWordmark = '/assets/nftrees-wordmark.png';
const christmasWordmark = '/assets/nftrees-wordmark-christmas.png';
let seasonalImageUnavailable = false;
wordmark?.addEventListener('error', () => {
  if (wordmark.getAttribute('src') === christmasWordmark) {
    seasonalImageUnavailable = true;
    wordmark.setAttribute('src', regularWordmark);
  }
});
const targets = () => document.querySelectorAll('.site-header, .grove-intro, .hero');
function updateLights() {
  clearTimeout(timer);
  const remaining = endsAt - Date.now();
  const image = remaining > 0 && !seasonalImageUnavailable ? christmasWordmark : regularWordmark;
  if (wordmark && wordmark.getAttribute('src') !== image) wordmark.setAttribute('src', image);
  if (remaining <= 0) {
    document.querySelectorAll('.holiday-lights').forEach(strand => strand.remove());
    document.querySelectorAll('.holiday-lit').forEach(target => target.classList.remove('holiday-lit'));
    return;
  }
  for (const target of targets()) {
    if (target.querySelector(':scope > .holiday-lights')) continue;
    const strand = document.createElement('div');
    strand.className = 'holiday-lights'; strand.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 24; i++) strand.append(document.createElement('span'));
    target.classList.add('holiday-lit'); target.prepend(strand);
  }
  // Short bounded timers handle long-open tabs without setTimeout overflow.
  timer = setTimeout(updateLights, Math.min(remaining, 60_000));
}
updateLights();
document.addEventListener('visibilitychange', updateLights);
window.addEventListener('pageshow', updateLights);
window.addEventListener('pagehide', () => clearTimeout(timer));
