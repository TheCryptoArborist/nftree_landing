import { allocation, poolPrice } from './allocation.js';
import { suiPrice } from '../grove-market.js';
import { SUI_NETWORK, suiLinkSeed, proofText, validCode, validWallet } from './protocol.js?v=3';

const origin = 'https://nftree.net';
async function verifyLink(wallet,code) {
  if (!validWallet(wallet)) return false;
  const bytes = new TextEncoder().encode(suiLinkSeed(wallet));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('') === code;
}
const root = document.getElementById('affiliate');
if (root && location.origin === origin && ['/', '/marketplace/', '/marketplace'].includes(location.pathname)) {
  mount();
}

function mount() {
  const $ = id => root.querySelector('#'+id);
  const code = new URL(location.href).searchParams.get('via');
  let account, recipient, snapshot, busy = false, revision = 0;
  root.hidden = false;
  const status = text => { $('affiliateStatus').textContent = text; };
  const api = async fields => {
    const response = await fetch('/.netlify/functions/nftree-partners',{
      method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
      redirect:'error',body:JSON.stringify({...fields,network:SUI_NETWORK}),signal:AbortSignal.timeout(20000),
    });
    const result = await response.json().catch(()=>null);
    if (!result || !response.ok) throw Error(result?.error || 'Referral service unavailable. Please retry.');
    if (result.network !== SUI_NETWORK) throw Error('Referral network mismatch. Refresh and try again.');
    return result;
  };

  let expiryTimer;
  const estimate = document.createElement('p');
  $('affiliateInvite').after(estimate);
  function render() {
    clearTimeout(expiryTimer);
    estimate.hidden = !snapshot;
    estimate.textContent = '';
    if (snapshot) {
      const expiry = Date.parse(snapshot.binding?.expires_at);
      const active = expiry > Date.now();
      const split = allocation(poolPrice,active);
      estimate.textContent = 'Your 25 SUI official purchase example · Referral '+suiPrice(split.referral)+
        ' · Project dev fee '+suiPrice(split.project)+'. Your total stays 25 SUI before gas. Sales are inactive.';
      if (active) expiryTimer = setTimeout(render,Math.min(2147483647,expiry-Date.now()+10));
      else if (snapshot.binding) snapshot = {...snapshot,binding:null};
    }
    const wallet = account?.accountAddress;
    const own = snapshot?.affiliate;
    const binding = snapshot?.binding;
    $('affiliateConnect').hidden = Boolean(wallet);
    $('affiliateRegister').hidden = !wallet || Boolean(own);
    $('affiliateView').hidden = !wallet;
    $('affiliateView').textContent = snapshot ? 'Refresh dashboard' : 'View dashboard';
    $('affiliateAccount').textContent = wallet ? 'Sui mainnet · '+wallet.slice(0,8)+'…'+wallet.slice(-6) : '';
    $('affiliateConfirm').hidden = !wallet || !recipient || recipient === wallet || Boolean(binding);
    $('affiliateInvite').hidden = !recipient && !binding;
    $('affiliateInvite').textContent = binding
      ? 'Your confirmed referrer is '+binding.recipient+' until '+new Date(binding.expires_at).toLocaleString()+'.'
      : recipient === wallet ? 'This is your own link. Self-referrals are excluded.'
      : recipient ? 'Invited by '+recipient+'. Confirm only if you recognize this wallet.' : '';
    $('affiliateDashboard').hidden = !own;
    $('affiliateLink').value = own ? origin+'/marketplace/?via='+own.code+'#referrals' : '';
    $('affiliateOpens').textContent = own?.opens ?? '';
    $('affiliateConfirmed').textContent = own?.confirmed ?? '';
    const networks = $('affiliateNetworks');
    if (networks) {
      networks.replaceChildren();
      for (const {network,address} of snapshot?.networks ?? []) {
        const line = document.createElement('p');
        const label = network === SUI_NETWORK ? 'Sui mainnet' : network;
        line.textContent = 'Verified wallet · '+label+' · '+address.slice(0,8)+'…'+address.slice(-6);
        networks.append(line);
      }
    }
    for (const button of root.querySelectorAll('button')) button.disabled = busy;
  }

  window.addEventListener('nftree:account', event => {
    const next = event.detail;
    if (account?.accountAddress === next?.accountAddress && account?.walletName === next?.walletName) return;
    revision++;
    account = validWallet(next?.accountAddress) ? next : null;
    snapshot = null;
    busy = false;
    status('');
    render();
  });

  async function sign(purpose) {
    if (busy || !account) return;
    const version = revision;
    const wallet = account.accountAddress;
    const link = purpose === 'confirm' ? code : null;
    busy = true;
    render();
    status('Preparing a single-use message…');
    try {
      const challenge = await api({action:'challenge',wallet,purpose,code:link});
      if (version !== revision) return;
      if (challenge.wallet !== wallet || challenge.code !== link || challenge.purpose !== purpose ||
          !validCode(challenge.nonce) || challenge.recipient !== (link ? recipient : null) ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(challenge.expires))
        throw Error('Wallet or referral changed. Review the link again.');
      status('Review the personal message in your wallet. There is no transaction.');
      const {signature} = await window.NFTreeWalletMint.signReferralClaim({...account,message:proofText(challenge)});
      if (version !== revision) return;
      const result = await api({action:'verify',wallet,nonce:challenge.nonce,signature});
      if (version !== revision) return;
      if (result.affiliate && !await verifyLink(wallet,result.affiliate.code))
        throw Error('Registration does not match this wallet.');
      if (version !== revision) return;
      if (result.binding && (result.binding.recipient === wallet ||
          !await verifyLink(result.binding.recipient,result.binding.code) ||
          !Number.isFinite(Date.parse(result.binding.expires_at))))
        throw Error('Unable to verify the confirmed referral.');
      if (version !== revision) return;
      snapshot = result;
      status(purpose === 'register' ? 'Your referral link is ready.' : purpose === 'confirm'
        ? 'Referral confirmed. No payment was made.' : result.affiliate ? 'Dashboard updated.' : 'You haven’t registered a referral link yet.');
    } catch (error) {
      if (version === revision) status(error.message || 'Verification cancelled. You can try again.');
    } finally {
      if (version === revision) { busy = false; render(); }
    }
  }

  $('affiliateConnect').onclick = () => {
    const button = document.getElementById('wallet') || document.getElementById('walletConnectButton');
    if (!button || button.disabled || !window.NFTreeWalletMint) return status('Wallet tools are still loading. Retry in a moment.');
    button.click();
  };
  $('affiliateRegister').onclick = () => sign('register');
  $('affiliateConfirm').onclick = () => sign('confirm');
  $('affiliateView').onclick = () => sign('dashboard');
  $('affiliateCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('affiliateLink').value); status('Link copied.'); }
    catch { $('affiliateLink').select(); status('Copy the selected link.'); }
  };
  $('affiliateShare').hidden = !navigator.share;
  $('affiliateShare').onclick = () => navigator.share({
    title:'NFTree',text:'My NFTree referral link. I may earn 4% on eligible future official sales.',url:$('affiliateLink').value,
  }).catch(()=>{});
  window.addEventListener('pagehide', () => {
    revision++;
    busy = false;
    snapshot = null;
    status('');
    render();
  });
  render();
  if (code !== null) {
    const section = document.getElementById('referrals');
    const tabs = document.querySelector('.tabs');
    if (tabs) tabs.before(section);
    section.scrollIntoView({block:'start'});
    if (!validCode(code)) return status('Invalid referral link.');
    const key = 'nftree:opened:'+code;
    let seen = false;
    try { seen = sessionStorage.getItem(key) === '1'; } catch {}
    api({action:seen ? 'resolve' : 'open',code}).then(async data=>{
      if (!await verifyLink(data.recipient,code)) throw Error('Invalid referrer.');
      try { sessionStorage.setItem(key,'1'); } catch {}
      recipient = data.recipient;
      render();
    }).catch(error=>status(error.message));
  }
}
