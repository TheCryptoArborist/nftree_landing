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
