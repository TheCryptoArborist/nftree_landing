import {nameIssue} from './referral-name.js';
import {validCode,SUI_NETWORK} from './protocol.js?v=4';
const name=location.pathname.match(/^\/r\/([^/]+)\/?$/)?.[1];
const invalid='This invitation is unavailable. Ask the sender to check their link.';
const notice=document.getElementById('notice');
if(location.origin!=='https://nftree.net'||nameIssue(name))notice.textContent=invalid;
else try{
  const response=await fetch('/.netlify/functions/nftree-partners',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'resolveName',name,network:SUI_NETWORK}),
    signal:AbortSignal.timeout(12000)});
  const data=await response.json();
  if(response.status===404)notice.textContent=invalid;
  else if(response.ok&&validCode(data.code)&&data.network===SUI_NETWORK&&data.name?.toLowerCase()===name.toLowerCase())
    location.replace('/marketplace/?via='+data.code+'#referrals');
  else throw Error();
}catch{notice.textContent='Could not check the invitation. Refresh to try again.'}
