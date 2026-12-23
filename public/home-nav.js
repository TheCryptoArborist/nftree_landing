const more = document.getElementById('homeMore');
document.addEventListener('click', event => {
  if (!more.contains(event.target) || event.target.closest('a')) more.open = false;
});
document.addEventListener('focusin', event => {
  if (!more.contains(event.target)) more.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && more.open) {
    more.open = false;
    more.querySelector('summary').focus();
  }
});

const guide = document.getElementById('refGuide');
const help = document.querySelector('.invite-help');
const start = document.getElementById('guideStart');
const create = document.getElementById('createReferral');
const quickBar = document.getElementById('quickReferral');
if (guide?.showModal && help && start && create && quickBar) {
  help.addEventListener('click', event => {
    event.preventDefault();
    start.textContent = quickBar.hidden ? 'Create my referral link' : 'View my referral tools';
    guide.showModal();
  });
  start.addEventListener('click', () => {
    guide.close();
    if (!quickBar.hidden) {
      const action = document.getElementById('quickAction');
      quickBar.scrollIntoView({block:'center'});
      if (!action.hidden && !action.disabled) action.focus({preventScroll:true});
    } else if (!create.hidden) {
      create.click();
    } else {
      location.hash = 'referrals';
    }
  });
}

// Hidden shared-page sections must not start media downloads.
;(() => {
  const video = document.querySelector('.hero-video-frame video');
  const play = document.getElementById('heroPlayback');
  if (!video || !play) return;
  const wide = matchMedia('(min-width: 761px)');
  function sync() {
    if (!wide.matches || !video.getClientRects().length || document.hidden) {
      video.pause();
      return;
    }
    if (!video.hasAttribute('poster')) video.poster = '/assets/ring-v1.webp';
    play.hidden = false;
  }
  function label() {
    play.textContent = video.ended ? '▶︎ Replay' : video.paused ? '▶︎ Play preview' : 'Ⅱ Pause';
  }
  play.addEventListener('click', async () => {
    if (!video.paused) return video.pause();
    if (!video.hasAttribute('src') || video.error) video.src = '/assets/ring-preview-v1.mp4';
    try { await video.play(); }
    catch (error) {
      if (error.name !== 'AbortError') play.textContent = 'Retry preview';
    }
  });
  for (const event of ['play','pause','ended']) video.addEventListener(event,label);
  wide.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',() => video.pause());
  window.addEventListener('pageshow',sync);
  if ('ResizeObserver' in window) new ResizeObserver(sync).observe(video);
  sync();
})();
