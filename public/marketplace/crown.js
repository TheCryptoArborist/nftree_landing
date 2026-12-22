// Advisory only. TREE Arcade authenticates the player and repeats its own check.
const panel = document.getElementById('crown');
const status = document.getElementById('crownStatus');
const button = document.getElementById('crownCheck');
const link = document.getElementById('crownPreview');
const initial = status.textContent;
let wallet = '', controller, expiry;

function reset() {
  controller?.abort();
  controller = null;
  clearTimeout(expiry);
  panel.removeAttribute('data-ready');
  link.textContent = 'View event preview ↗';
  button.hidden = !wallet;
  button.disabled = false;
  button.textContent = 'Check ownership';
  status.textContent = wallet ? 'Check this wallet for an original NFTree. No signature or payment needed.' : initial;
}

async function check() {
  if (!wallet || button.disabled) return;
  reset();
  const request = new AbortController();
  controller = request;
  const short = wallet.slice(0, 6) + '…' + wallet.slice(-4);
  button.disabled = true;
  button.textContent = 'Checking…';
  status.textContent = 'Checking NFTree ownership for ' + short + ' on Sui…';
  try {
    const {ownsOriginal} = await import('./crown-reader.js');
    if (request.signal.aborted) return;
    const found = await ownsOriginal(wallet, request.signal);
    if (request.signal.aborted) return;
    if (found) {
      panel.setAttribute('data-ready', '');
      status.textContent = 'Ownership confirmed for ' + short + '. Sign in to TREE Arcade with this same wallet and select “Check my NFTree eligibility.” Keep your NFTree for each ranked run.';
      link.textContent = 'Check eligibility in Arcade ↗';
      expiry = setTimeout(reset, 120000);
    } else {
      status.textContent = 'No original NFTree visible for ' + short + ' yet. If you just bought one, wait a moment and check again. Don’t buy again.';
    }
  } catch {
    if (!request.signal.aborted) status.textContent = 'Ownership check unavailable. Try again shortly. This does not mean your purchase failed.';
  } finally {
    if (!request.signal.aborted) {
      button.disabled = false;
      button.textContent = 'Check again';
    }
  }
}

button.addEventListener('click', check);
window.addEventListener('nftree:account', ({detail}) => {
  const next = /^0x[a-f0-9]{64}$/i.test(detail?.accountAddress) ? detail.accountAddress.toLowerCase() : '';
  if (next === wallet) return;
  wallet = next;
  reset();
});
window.addEventListener('nftree:mint-complete', ({detail}) => {
  if (!wallet || detail?.buyer?.toLowerCase() !== wallet) return;
  reset();
  check();
  panel.scrollIntoView({block:'nearest'});
});
window.addEventListener('pagehide', reset);
