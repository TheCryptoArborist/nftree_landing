import {nameIssue,nameMessage,personalUrl} from './referral-name.js';
import {validCode,SUI_NETWORK} from './protocol.js?v=4';

async function download(url) {
  const {qrcode}=await import('./vendor/qrcode-2.0.4.js');
  const qr=qrcode(0,'Q');
  qr.addData(url);
  qr.make();
  const n=qr.getModuleCount(),scale=Math.ceil(1080/(n+8));
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=(n+8)*scale;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#061e22';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)
    if(qr.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
  const link=document.createElement('a');
  link.download='NFTree-referral.png';
  link.href=canvas.toDataURL('image/png');
  link.click();
}

export function linkTools(api,account,showUrl){
  const dialog=document.createElement('dialog');
  dialog.id='customReferral';
  dialog.setAttribute('aria-labelledby','nameHeading');
  dialog.innerHTML=`
    <button type="button" aria-label="Close" id="nameClose">×</button>
    <h2 id="nameHeading">Customize my link</h2>
    <p>Choose a public name for this wallet. You get one name and cannot change it. Your original link will still work.</p>
    <label for="nameInput">nftree.net/r/</label>
    <input id="nameInput" maxlength="24" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="YourChannel" aria-describedby="nameRules">
    <small id="nameRules">3–24 letters or numbers. Start with a letter. Capitalization does not reserve a second name.</small>
    <p id="nameStatus" role="status"></p>
    <button type="button" id="nameSubmit">Check availability</button>`;
  document.body.append(dialog);
  const el=id=>dialog.querySelector('#name'+id);
  const input=el('Input'),submit=el('Submit'),note=el('Status');
  let active=null,checked='',operation=0;
  const controls=[];
  for(const id of ['quickShare','affiliateShare']){
    const anchor=document.getElementById(id);
    if(!anchor)continue;
    const custom=document.createElement('button'),qr=document.createElement('button');
    custom.type=qr.type='button';
    qr.textContent='Download QR';
    custom.hidden=qr.hidden=true;
    anchor.after(custom,qr);
    controls.push({custom,qr});
    custom.onclick=()=>{
      if(!active)return;
      if(active.failed){refresh(active);return}
      input.value='';
      reset();
      dialog.showModal();
      input.focus();
    };
    qr.onclick=async()=>{
      const state=active;
      if(!state)return;
      try{await download(state.url)}
      catch{if(state===active)qr.textContent='QR unavailable · Retry'}
    };
  }
  function reset(){
    operation++;
    checked='';
    input.disabled=submit.disabled=el('Close').disabled=false;
    submit.textContent='Check availability';
    note.textContent='';
  }
  el('Close').onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(input.disabled)e.preventDefault()};
  dialog.onclose=reset;
  input.oninput=reset;
  function update(){
    for(const {custom,qr} of controls){
      custom.hidden=!active||active.pending||!!active.name;
      custom.textContent=active?.failed?'Retry custom link':'Customize my link';
      qr.hidden=!active;
    }
    if(active)showUrl(active.url);
  }
  function apply(state,data){
    if(state!==active)return;
    if(data.code!==state.code||(data.name!==null&&nameIssue(data.name)))throw Error('Link mismatch.');
    state.name=data.name;
    if(data.name)state.url=personalUrl(data.name);
    state.pending=false;
    update();
  }
  async function refresh(state){
    state.pending=true;
    state.failed=false;
    update();
    try{apply(state,await api({action:'nameInfo',code:state.code}))}
    catch{if(active===state){state.failed=true;state.pending=false;update()}}
  }
  submit.onclick=async()=>{
    const state=active,name=input.value,op=++operation;
    const current=()=>state===active&&op===operation&&dialog.open;
    if(!state)return;
    if(nameIssue(name)){note.textContent=nameIssue(name);return}
    submit.disabled=true;
    try{
      if(checked!==name){
        note.textContent='Checking…';
        const data=await api({action:'checkName',name});
        if(!current())return;
        if(data.name!==name||data.available!==true)throw Error('Name taken. Try another.');
        checked=name;
        note.textContent=personalUrl(name)+' is available. First signed claim wins.';
        submit.textContent='Sign to claim this name';
        return;
      }
      input.disabled=el('Close').disabled=true;
      const wallet=account().accountAddress;
      note.textContent='Review the free personal message in your wallet.';
      const ticket=await api({action:'claimName',name,wallet,code:state.code});
      if(!current())return;
      if(ticket.name!==name||ticket.wallet!==wallet||ticket.code!==state.code||
        ticket.network!==SUI_NETWORK||Date.parse(ticket.expires)<=Date.now())
        throw Error('The wallet or name changed. Try again.');
      const {signature}=await window.NFTreeWalletMint.signReferralClaim({...account(),message:nameMessage(ticket)});
      if(!current())return;
      const data=await api({action:'verify',wallet,nonce:ticket.nonce,signature});
      if(!current())return;
      if(data.name!==name)throw Error('Refresh to verify your name.');
      apply(state,data);
      dialog.close();
    }catch(e){
      if(current()){reset();note.textContent=e.message||'Claim cancelled.'}
    }finally{
      if(state===active&&op===operation)
        submit.disabled=input.disabled=el('Close').disabled=false;
    }
  };
  return {
    clear(){
      active=null;
      dialog.close();
      el('Close').disabled=false;
      reset();
      update();
    },
    use(code){
      if(!validCode(code)||!account())return;
      if(active?.code===code){update();return}
      active={code,url:'https://nftree.net/marketplace/?via='+code+'#referrals'};
      refresh(active);
    }
  };
}
