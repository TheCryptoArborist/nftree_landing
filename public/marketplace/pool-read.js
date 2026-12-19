import {proofText,validWallet,validCode,SUI_NETWORK,suiLinkSeed} from './protocol.js?v=5';

export async function readPool(wallet,purpose,sign,current){
 if(location.origin!=='https://nftree.net'||!validWallet(wallet)||!['poolPreview','poolLedger'].includes(purpose))
   throw Error('Open NFTree.net with your Sui account.');
 const request=async fields=>{
   if(!current())throw Error('Wallet changed. Reconnect.');
   const response=await fetch('/.netlify/functions/nftree-partners',{method:'POST',
    headers:{'Content-Type':'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000),
    body:JSON.stringify({...fields,wallet,network:SUI_NETWORK})});
   const data=await response.json();
   if(!current()||!response.ok||data.network!==SUI_NETWORK||data.wallet!==wallet)
     throw Error('Could not verify this account. Check your wallet and try again.');
   return data;
 };
 const c=await request({action:'challenge',purpose});
 if(c.purpose!==purpose||!validCode(c.nonce)||c.code!==null||
    !(Date.parse(c.expires)>Date.now()&&Date.parse(c.expires)<=Date.now()+330000))
   throw Error('Invalid review challenge.');
 const {signature}=await sign(proofText(c));
 if(!signature||Date.parse(c.expires)<=Date.now())throw Error('Review expired or cancelled.');
 const result=await request({action:'verify',nonce:c.nonce,signature});
 if(result.payments!==false)throw Error('Unexpected payment setting.');
 if(purpose==='poolPreview'){
   const b=result.binding;
   if(b?.recipient===null&&b.code===null)return null;
   if(!validWallet(b?.recipient)||b.recipient===wallet||!validCode(b.code))throw Error('Invalid referral.');
   const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(suiLinkSeed(b.recipient)));
   if(Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==b.code||!current())
     throw Error('Recipient mismatch.');
   return b;
 }
 return result;
}
