// One-time 2026 season: December 31, 11:59 p.m. America/Chicago (UTC-06:00).
const endsAt = Date.parse('2026-12-31T23:59:00-06:00');
let timer;
const targets = () => document.querySelectorAll('.site-header, .grove-intro, .hero');
function updateLights() {
  clearTimeout(timer);
  const remaining = endsAt - Date.now();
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
