import { allocation, poolPrice } from './allocation.js';
import { suiPrice } from '../grove-market.js';
import { SUI_NETWORK, suiLinkSeed, proofText, validCode, validWallet } from './protocol.js?v=4';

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

  const pendingKey = 'nftree:pending-wallet:v1';
  function pending() {
    try {
      const p = JSON.parse(sessionStorage.getItem(pendingKey));
      if (validCode(p?.nonce) && validWallet(p.wallet) && validWallet(p.root) &&
          validCode(p.code) && validWallet(p.recipient) && Date.parse(p.expires)>Date.now()) return p;
    } catch {}
    return null;
  }
  async function linkWallet(finish) {
    if (!account || busy) return;
    const version = revision;
    const current = account.accountAddress;
    const binding = snapshot?.binding;
    const request = finish ? pending() : {
      wallet:$('linkAddress').value.trim(),root:current,recipient:binding?.recipient,code:binding?.code,
    };
    if (!request || !validWallet(request.wallet) || request.wallet === request.root ||
        request.wallet === request.recipient || (finish ? request.wallet !== current :
        !binding?.permanent || binding.root_wallet !== current))
      return status('Choose a different Sui wallet you control and check the full address.');
    busy = true;
    render();
    try {
      const intent = await api(finish ? {action:'pendingLink',wallet:current,nonce:request.nonce} :
        {action:'challenge',purpose:'link',wallet:request.wallet,root:current,code:request.code});
      if (intent.purpose !== 'link' || !validCode(intent.nonce) ||
          (finish && intent.nonce !== request.nonce) || !(Date.parse(intent.expires)>Date.now()) ||
          ['wallet','root','recipient','code'].some(k=>intent[k]!==request[k]) ||
          !await verifyLink(intent.recipient,intent.code)) throw Error('Link details changed. Start again.');
      if (version !== revision) return;
      if (!window.confirm('Permanently link '+intent.wallet+' to '+intent.root+
        ' for referrals? Both wallets will always use referrer '+intent.recipient+'. This cannot be undone.')) return;
      const {signature} = await window.NFTreeWalletMint.signReferralClaim({...account,message:proofText(intent)});
      if (version !== revision) return;
      const data = await api({action:finish?'verify':'authorizeLink',wallet:current,nonce:intent.nonce,signature});
      if (version !== revision) return;
      if (finish) {
        if (!data.binding?.permanent || data.binding.root_wallet !== intent.root ||
            data.binding.code !== intent.code || data.binding.recipient !== intent.recipient)
          throw Error('Refresh your dashboard to verify the binding.');
        snapshot = data;
        sessionStorage.removeItem(pendingKey);
        status('Wallet linked permanently. No funds moved.');
      } else {
        // Keep only the public request details in this tab. No signatures.
        sessionStorage.setItem(pendingKey,JSON.stringify(intent));
        $('linkAddress').value = '';
        status('Original wallet verified. Connect the second wallet in this tab within five minutes.');
      }
    } catch (error) {
      if (version === revision) status(error.message || 'Unable to link wallets. Refresh your dashboard.');
    } finally {
      if (version === revision) {busy=false; render();}
    }
  }
  $('linkStart').onclick = () => linkWallet(false);
  $('linkFinish').onclick = () => linkWallet(true);
  $('linkCancel').onclick = () => {
    sessionStorage.removeItem(pendingKey);
    status('Request hidden. Unfinished requests expire automatically.');
    render();
  };
  let expiryTimer, pendingTimer;
  const estimate = document.createElement('p');
  $('affiliateInvite').after(estimate);
  function render() {
    clearTimeout(expiryTimer);
    estimate.hidden = !snapshot;
    estimate.textContent = '';
    if (snapshot) {
      const expiry = Date.parse(snapshot.binding?.expires_at);
      const active = snapshot.binding?.permanent === true || expiry > Date.now();
      const split = allocation(poolPrice,active);
      estimate.textContent = 'Your 25 SUI official purchase example · Referral '+suiPrice(split.referral)+
        ' · Project dev fee '+suiPrice(split.project)+'. Your total stays 25 SUI before gas. Example only. Payouts are disabled.';
      if (active && !snapshot.binding.permanent) expiryTimer = setTimeout(render,Math.min(2147483647,expiry-Date.now()+10));
      else if (!active && snapshot.binding) snapshot = {...snapshot,binding:null};
    }
    const wallet = account?.accountAddress;
    const own = snapshot?.affiliate;
    const binding = snapshot?.binding;
    $('affiliateConnect').hidden = Boolean(wallet);
    $('affiliateRegister').hidden = !wallet || Boolean(own);
    $('affiliateView').hidden = !wallet;
    $('affiliateView').textContent = snapshot ? 'Refresh dashboard' : 'View dashboard';
    $('affiliateAccount').textContent = wallet ? 'Sui mainnet · '+wallet.slice(0,8)+'…'+wallet.slice(-6) : '';
    const wait = pending();
    clearTimeout(pendingTimer);
    if (wait) pendingTimer = setTimeout(render,Math.min(300010,Date.parse(wait.expires)-Date.now()+10));
    $('linkPending').hidden = !wait;
    $('linkFinish').hidden = !wait || wallet !== wait.wallet;
    $('linkInstructions').textContent = wait ? 'Connect '+wait.wallet+' in this tab by '+
      new Date(wait.expires).toLocaleTimeString()+' to confirm '+wait.recipient+' as your permanent referrer.' : '';
    $('buyerWallets').hidden = !binding?.permanent || binding.root_wallet !== wallet || Boolean(wait);
    $('linkedMembers').textContent = (snapshot?.members ?? []).map(x=>x.buyer).join(' · ');
    $('affiliateConfirm').textContent = binding && !binding.permanent ? 'Make this referral permanent' : 'Confirm permanent referrer';
    $('affiliateConfirm').hidden = !wallet || Boolean(wait) || (binding ? binding.permanent :
      !recipient || recipient === wallet);
    $('affiliateInvite').hidden = !recipient && !binding;
    $('affiliateInvite').textContent = binding
      ? binding.permanent ? 'Permanent referrer · '+binding.recipient+'. This cannot be changed.'
      : 'Your confirmed referrer is '+binding.recipient+' until '+new Date(binding.expires_at).toLocaleString()+'.'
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
    $('linkAddress').value = '';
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
    const link = purpose === 'bind' ? snapshot?.binding?.code ?? code : null;
    const expected = link ? snapshot?.binding?.recipient ?? recipient : null;
    if (purpose === 'bind' && (!validCode(link) || !validWallet(expected))) return;
    if (link && !window.confirm('Permanently confirm '+expected+
      ' as your referrer for all eligible purchases across linked wallets? This cannot be undone.')) return;
    busy = true;
    render();
    status('Preparing a single-use message…');
    try {
      const challenge = await api({action:'challenge',wallet,purpose,code:link});
      if (version !== revision) return;
      if (challenge.wallet !== wallet || challenge.code !== link || challenge.purpose !== purpose ||
          !validCode(challenge.nonce) || challenge.recipient !== expected ||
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
          (result.binding.permanent ? result.binding.expires_at !== null || !validWallet(result.binding.root_wallet)
          : !Number.isFinite(Date.parse(result.binding.expires_at)))))
        throw Error('Unable to verify the confirmed referral.');
      if (version !== revision) return;
      if (link && (!result.binding?.permanent || result.binding.code !== link))
        throw Error('Refresh your dashboard to verify the binding.');
      snapshot = result;
      status(purpose === 'register' ? 'Your referral link is ready.' : purpose === 'bind'
        ? 'Referral confirmed permanently. No payment was made.' : result.affiliate ? 'Dashboard updated.' : 'You haven’t registered a referral link yet.');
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
  $('affiliateConfirm').onclick = () => sign('bind');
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
