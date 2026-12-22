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
