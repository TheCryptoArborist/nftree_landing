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

// Preserve entry from an invitation, including links without a fragment.
if (new URLSearchParams(location.search).has('via') && !location.hash) {
  const panel = document.getElementById('referrals');
  panel.classList.add('invite-open');
  window.addEventListener('hashchange', () => panel.classList.remove('invite-open'), {once:true});
}
