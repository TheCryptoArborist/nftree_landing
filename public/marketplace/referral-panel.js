import {linkTools} from './link-tools.js?v=10';
import {firstInvite,preserved,rememberBinding} from './first-click.js';
import { SUI_NETWORK, suiLinkSeed, proofText, validCode, validWallet } from './protocol.js?v=4';

const origin = 'https://nftree.net';
async function walletCode(wallet) {
  if (!validWallet(wallet)) return false;
  const bytes = new TextEncoder().encode(suiLinkSeed(wallet));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function verifyLink(wallet,code) {
  return validWallet(wallet) && await walletCode(wallet)===code;
}
// An invitation is a checkout hint. Only the service can establish a binding.
export let shopping = Object.freeze({state:'checking'});
function updateShop(state, wallet, code=null, recipient=null) {
  shopping=Object.freeze({state,wallet,code,recipient});
  const line=document.getElementById('shopInvite');
  if(line) {
    line.textContent=({
      saved:'Invite saved in this browser. Existing permanent referrals take priority. TradePort is excluded.',
      self:'This is your own link. Self-referrals are excluded.',
      unavailable:'Unable to check the invitation. Reopen your link to retry.'
    })[state] || '';
    line.hidden=!line.textContent;
  }
  window.dispatchEvent(new Event('nftree:shopping'));
}
export function checkoutInvite(wallet) {
  const current=shopping;
  if(!validWallet(wallet)||current.wallet!==wallet||!['saved','none','self'].includes(current.state))
    throw Error('Check the wallet and invitation again.');
  if(current.state==='saved'&&!preserved(wallet,current.code))throw Error('Invitation changed.');
  return current.state==='saved'?current.code:null;
}
const root = document.getElementById('affiliate');
if (root && location.origin === origin && ['/', '/mint', '/mint/', '/marketplace/', '/marketplace'].includes(location.pathname)) {
  mount();
}

function mount() {
  const $ = id => root.querySelector('#'+id);
  const incoming = new URL(location.href).searchParams.get('via');
  let code, known=false, loading=false, attempt, generation=0;
  const resolving=new Map();
  async function resolve(value){
    if(!validCode(value))throw Object.assign(Error('Invalid referral link.'),{invalidInvite:true});
    if(!resolving.has(value)){
      const lookup=(async()=>{
        const key='nftree:opened:'+value;
        let seen=false;
        try{seen=sessionStorage.getItem(key)==='1'}catch{}
        const data=await api({action:value===incoming&&!seen?'open':'resolve',code:value});
        if(!await verifyLink(data.recipient,value))throw Error('Invalid referrer.');
        if(value===incoming)try{sessionStorage.setItem(key,'1')}catch{}
        return {code:value,recipient:data.recipient};
      })();
      resolving.set(value,lookup);
      lookup.catch(()=>resolving.delete(value));
    }
    return resolving.get(value);
  }
  async function loadInvite(link=null,selected=null){
    const token=++generation, wallet=account?.accountAddress;
    const current=()=>token===generation;
    updateShop('checking',wallet);
    loading=true;known=false;
    code=recipient=null;
    render();
    try{
      const invite=await firstInvite({wallet,incoming:link,resolve,current});
      if(!current())return;
      code=invite?.code;
      recipient=invite?.recipient;known=invite?.known===true;
      updateShop(!recipient?'none':recipient===wallet?'self':'saved',wallet,code,recipient);
      if(link && code){
        const url=new URL(location.href);
        url.searchParams.delete('via');
        history.replaceState(history.state,'',url);
      }
    }catch(error){
      if(current())updateShop('unavailable',wallet);
      if(current())status('Could not verify the first invite. Refresh before signing. '+error.message);
    }finally{
      if(current()){
        loading=false;
        render();
        if(!known&&selected&&wallet&&selected===code&&recipient!==wallet&&!pending()&&!snapshot?.binding)
          await sign('bind');
      }
    }
  }
  let account, recipient, snapshot, busy = false, revision = 0;
  root.hidden = false;
  const status = text => { $('affiliateStatus').textContent = text; };
  const api = async fields => {
    const response = await fetch('/.netlify/functions/nftree-partners',{
      method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
      redirect:'error',body:JSON.stringify({...fields,network:SUI_NETWORK}),signal:AbortSignal.timeout(20000),
    });
    const result = await response.json().catch(()=>null);
    if (!result || !response.ok) throw Object.assign(Error(result?.error || 'Referral service unavailable. Please retry.'),{
      invalidInvite:[400,404].includes(response.status)&&result?.error==='Unknown referral link.'
    });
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
  let tools=false;
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.id='affiliateTools';
  $('affiliateView').after(toggle);
  toggle.onclick=()=>{
    tools=!tools;
    attempt=null;
    status('');
    render();
  };
  function render() {
    clearTimeout(expiryTimer);
    if (snapshot) {
      const expiry = Date.parse(snapshot.binding?.expires_at);
      const active = snapshot.binding?.permanent === true || expiry > Date.now();
      if (active && !snapshot.binding.permanent) expiryTimer = setTimeout(render,Math.min(2147483647,expiry-Date.now()+10));
      else if (!active && snapshot.binding) snapshot = {...snapshot,binding:null};
    }
    const wallet = account?.accountAddress;
    const own = snapshot?.affiliate;
    const binding = snapshot?.binding;
    $('affiliateConnect').hidden = Boolean(wallet);
    const hasInvite=!known&&!!recipient&&recipient!==wallet&&!binding&&!pending();
    const invited=hasInvite&&!tools;
    toggle.hidden=!hasInvite;
    toggle.textContent=tools?'Back to my invite':'Referrer tools';
    $('affiliateConnect').textContent=invited?'Connect & sign permanent referral':'Connect wallet';
    $('affiliateRegister').hidden = !wallet || Boolean(own) || invited || !!pending();
    $('registerHint').hidden=invited||!!own||!!pending();
    $('inviteTerms').hidden=!(invited||binding&&!binding.permanent);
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
    $('affiliateSign').hidden=!wallet||!!wait||(!invited&&(!binding||binding.permanent));
    $('affiliateSign').textContent=binding?'Sign to make this permanent':'Sign permanent referral';
    $('affiliateInvite').hidden=(tools&&hasInvite)||(!recipient&&!binding&&!loading);
    $('affiliateInvite').textContent=binding
      ? binding.permanent?'Permanent referrer · '+binding.recipient+'. This cannot be changed.'
      :'Current referrer · '+binding.recipient+' until '+new Date(binding.expires_at).toLocaleString()+'.'
      : loading?'Checking your invite…'
      : known?'Previously confirmed in this browser. Select View dashboard to verify your saved referrer.'
      : recipient===wallet?'This is your own link. Self-referrals are excluded.'
      : recipient?(incoming&&incoming!==code?'Earlier invite kept. ':'')+'First invite in this browser · '+recipient+' · Pending signature. Existing permanent referrals always apply.':'';
    $('affiliateDashboard').hidden = !own;
    $('affiliateLink').value = own ? origin+'/?via='+own.code : '';
    if(own)names.use(own.code);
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
    if(bar)quick('Action').disabled=busy||loading;
    for (const button of root.querySelectorAll('button')) button.disabled = busy || loading;
  }

  const create=document.getElementById('createReferral');
  if(create)create.onclick=()=>{
    // Open only the wallet picker. Registration requires a separate explicit action.
    const button=document.getElementById('walletConnectButton');
    if(!button || button.disabled || button.hidden)location.hash='referrals';
    else button.click();
  };
  const bar=document.getElementById('quickReferral');
  const quick=id=>document.getElementById('quick'+id);
  const names=linkTools(api,()=>account,url=>{
    if(bar&&mode==='ready')quick('Url').value=url;
    if(snapshot?.affiliate)$('affiliateLink').value=url;
  });
  let mode,lookupId=0;
  function displayQuick(state,note='',value=''){
    mode=state;
    quick('Note').textContent=note;
    quick('Url').value=value;
    quick('Url').hidden=!value;
    quick('Share').hidden=!value||!navigator.share;
    quick('Action').hidden=state==='checking';
    quick('Action').textContent={ready:'Copy link',new:'Create my link',error:'Retry'}[state]||'';
    render();
  }
  async function checkQuick(){
    if(!bar)return;
    const id=++lookupId,wallet=account?.accountAddress;
    bar.hidden=!wallet;
    if(create)create.hidden=!!wallet;
    quick('Wallet').textContent=wallet?wallet.slice(0,6)+'…'+wallet.slice(-4):'';
    displayQuick('checking','Checking your link…');
    if(!wallet)return;
    try{
      const value=await walletCode(wallet);
      if(id!==lookupId)return;
      const data=await api({action:'resolve',code:value});
      if(id!==lookupId)return;
      if(data.recipient!==wallet)throw Error();
      displayQuick('ready','',origin+'/?via='+value);
      names.use(value);
    }catch(e){
      if(id!==lookupId)return;
      if(e.invalidInvite)displayQuick('new','One free signature registers your public wallet. No gas.');
      else displayQuick('error','Could not verify your link.');
    }
  }
  if(bar){
    quick('Action').onclick=async()=>{
      if(busy||loading||!account)return;
      if(mode==='error')return checkQuick();
      const id=lookupId;
      if(mode==='new'){
        quick('Note').textContent='Review the registration message in your wallet.';
        await sign('register');
        if(id===lookupId&&mode==='new')quick('Note').textContent=$('affiliateStatus').textContent;
      }else if(mode==='ready'){
        try{
          await navigator.clipboard.writeText(quick('Url').value);
          if(id===lookupId)quick('Note').textContent='Link copied.';
        }catch{
          if(id===lookupId){quick('Url').select();quick('Note').textContent='Copy the selected link.'}
        }
      }
    };
    quick('Share').onclick=()=>navigator.share({title:'NFTree',text:'I may earn 4% on eligible future NFTree sales.',url:quick('Url').value}).catch(()=>{});
  }

  window.addEventListener('nftree:account', event => {
    const next = event.detail;
    if (account?.accountAddress === next?.accountAddress && account?.walletName === next?.walletName) return;
    names.clear();
    revision++;
    $('linkAddress').value = '';
    const selected=attempt?.code;
    attempt=null;
    account = validWallet(next?.accountAddress) ? next : null;
    snapshot = null;
    busy = false;
    status('');
    checkQuick();
    loadInvite(loading?new URL(location.href).searchParams.get('via'):null,selected);
  });

  async function sign(purpose) {
    if (busy || !account) return;
    const version = revision;
    const wallet = account.accountAddress;
    const link = purpose === 'bind' ? snapshot?.binding?.code ?? code : null;
    const expected = link ? snapshot?.binding?.recipient ?? recipient : null;
    if (purpose === 'bind' && (!validCode(link) || !validWallet(expected))) return;
    if (loading || (link && (wallet===expected || pending())))return;
    const unchanged=()=>!link||snapshot?.binding?.code===link||preserved(wallet,link);
    busy = true;
    render();
    status('Preparing a single-use message…');
    try {
      if(!unchanged())throw Error('Referral changed. Reload the page.');
      const challenge = await api({action:'challenge',wallet,purpose,code:link});
      if (version !== revision) return;
      if (!unchanged() || challenge.wallet !== wallet || challenge.code !== link || challenge.purpose !== purpose ||
          !validCode(challenge.nonce) || challenge.recipient !== expected ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(challenge.expires))
        throw Error('Wallet or referral changed. Review the link again.');
      status('Review the personal message in your wallet. There is no transaction.');
      const {signature} = await window.NFTreeWalletMint.signReferralClaim({...account,message:proofText(challenge)});
      if (version !== revision) return;
      if(!unchanged())throw Error('Referral changed. Reload the page.');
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
      if(version!==revision)return;
      if(result.binding?.permanent){
        known=true;
        try{
          rememberBinding(wallet,result.binding.code);
          updateShop('saved',wallet,result.binding.code,result.binding.recipient);
        }catch{updateShop('unavailable',wallet)}
      }else known=false;
      snapshot = result;
      if(bar&&result.affiliate){
        lookupId++;
        displayQuick('ready','',origin+'/?via='+result.affiliate.code);
      }
      status(purpose === 'register' ? 'Your referral link is ready.' : purpose === 'bind'
        ? 'Referral confirmed permanently. No payment was made.' : result.affiliate||result.binding ? 'Dashboard updated.' : 'You haven’t registered a referral link yet.');
    } catch (error) {
      if (version === revision) status(error.message || 'Verification cancelled. You can try again.');
    } finally {
      if (version === revision) { busy = false; render(); }
    }
  }

  $('affiliateConnect').onclick = () => {
    const button = document.getElementById('wallet') || document.getElementById('walletConnectButton');
    if (!button || button.disabled || !window.NFTreeWalletMint) return status('Wallet tools are still loading. Retry in a moment.');
    if(!tools&&recipient&&!pending()&&code){
      const ticket=attempt={code};
      const picker=document.getElementById('picker')||document.getElementById('walletPickerModal');
      const stop=()=>{if(attempt===ticket)attempt=null;observer.disconnect();clearTimeout(timer)};
      const observer=new MutationObserver(()=>{if(picker.hidden||picker.open===false)stop()});
      const timer=setTimeout(stop,90000);
      if(picker)observer.observe(picker,{attributes:true,attributeFilter:['hidden','open']});
    }
    button.click();
  };
  $('affiliateRegister').onclick = () => sign('register');
  $('affiliateSign').onclick = () => sign('bind');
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
    updateShop("checking",null);
    names.clear();
    revision++;generation++;attempt=null;
    if(bar){lookupId++;bar.hidden=true;quick('Url').value=''}
    busy = false;
    snapshot = null;
    status('');
    render();
  });
  checkQuick();
  render();
  if(incoming!==null && location.hash==='#referrals'){
    history.replaceState(history.state,'',location.pathname+location.search);
    window.scrollTo(0,0);
  }
  window.addEventListener('pageshow',e=>{if(e.persisted){loadInvite();checkQuick()}});
  loadInvite(incoming);
}
