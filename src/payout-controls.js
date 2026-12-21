import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {checkLocal,checkProof} from './payout-verification.js';
import {fromBase64,toBase64} from '@mysten/sui/utils';
import {destinations} from '../public/marketplace/payout-proof.js';

// One fixed window. Neither browser storage nor a later rebuild can extend it.
export const approved=true;
const opens=Date.parse('2026-12-21T05:40:00Z');
export const closes=Date.parse('2026-12-22T05:40:00Z');
export function withinWindow(now=Date.now()){return approved && now>=opens && now<closes}
const network='sui:mainnet';
function requireSafe(ok){if(!ok)throw Error('Payout review stopped')}

async function send(encoded,signature,digest,signal){
  requireSafe(withinWindow());
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify({
      query:'mutation ConfirmPayout($bytes:Base64!,$sigs:[Base64!]!){executeTransaction(transactionDataBcs:$bytes,signatures:$sigs){effects{transaction{digest}}}}',
      variables:{bytes:encoded,sigs:[signature]}
    })
  });
  requireSafe(response.ok);
  const {data,errors}=await response.json();
  requireSafe(!errors?.length && data?.executeTransaction?.effects?.transaction?.digest===digest);
}

export async function preparePayout({sender,digest,encoded,checkpointTime,checkPending,verify}){
  if(!withinWindow(Date.parse(checkpointTime)) || !withinWindow())return;
  requireSafe(destinations.includes(sender));
  const bytes=fromBase64(encoded);
  const json=await Transaction.from(bytes).toJSON();
  requireSafe(TransactionDataBuilder.getDigestFromBytes(bytes)===digest &&
    toBase64(await Transaction.from(json).build())===encoded);
  return ({wallet,current,signal,sign,submit,report,complete})=>{
    const account=wallet?.accounts?.find(a=>a.address===sender && a.chains.includes(network));
    const adapter=wallet?.features['sui:signTransaction'];
    const key='nftree:confirm:'+sender;
    let phase='review',signature,needsProof=false;
    // Wallet Standard getters may return a new feature object on every read.
    // Pin the original adapter for signing and recheck live capabilities and sender.
    const supported=feature=>feature?.version==='2.0.0' && typeof feature.signTransaction==='function';
    function issue(){
      if(!withinWindow())return 'Confirmation window closed.';
      if(!current() || signal.aborted)return 'Review expired or changed. Check status again.';
      if(location.origin!=='https://admin.nftree.net' || window.top!==window || location.pathname!=='/confirm')
        return 'Open https://admin.nftree.net/confirm directly.';
      if(!/^Slush\b/i.test(wallet?.name) || !account || account.address!==sender ||
        !wallet.accounts.some(a=>a.address===sender && a.chains?.includes(network)))
        return 'Share the selected payout address with Slush on Sui mainnet, then check status again.';
      if(!supported(adapter) || !supported(wallet.features['sui:signTransaction']))
        return 'Slush does not report separate transaction signing v2. Update Slush and check again.';
      if(typeof navigator.locks?.request!=='function')
        return 'This browser lacks Web Locks for duplicate protection. Try the Slush desktop extension in a current browser.';
      return '';
    }
    const safe=()=>!issue();
    const reason=issue();
    if(reason)return report(reason);
    function stop(){
      signature=undefined;
      phase='closed';
      sign.disabled=submit.disabled=true;
      sign.onclick=submit.onclick=null;
    }
    signal.addEventListener('abort',stop,{once:true});
    try{
      const prior=localStorage.getItem(key);
      if(prior)return report('Previous attempt. Check its receipt before continuing. '+prior);
    }catch{return report('Browser storage is required for duplicate protection.')}
    sign.textContent='Sign with Slush';
    submit.textContent='Submit confirmation · Up to 0.01 SUI';
    sign.disabled=false;
    sign.onclick=async()=>{
      if(phase!=='review')return;
      phase='signing';
      sign.disabled=true;
      let failure='The market or gas check failed. Check status again.';
      try{
        requireSafe(safe() && !localStorage.getItem(key));
        requireSafe(withinWindow(Date.parse(await checkPending(AbortSignal.any([signal,AbortSignal.timeout(20000)])))));
        requireSafe(safe() && !localStorage.getItem(key));
        failure='Slush did not return a signed transaction. Check the wallet prompt.';
        const signed=await adapter.signTransaction({account,chain:network,signal,
          transaction:{toJSON:async()=>{requireSafe(safe());return json}}});
        failure='Slush returned different transaction bytes. Stop and review the transaction.';
        requireSafe(signed.bytes===encoded);
        failure='Could not verify the wallet address or transaction signature. Check your Slush session.';
        needsProof=await checkLocal(bytes,signed.signature,sender);
        requireSafe(safe());
        signature=signed.signature;
        phase='signed';
        submit.disabled=false;
        report(needsProof?'Signed only. Submit sends the signature to Sui for zkLogin verification before execution. Check the digest and gas.':
          'Signed only. Check the digest and gas before submitting.');
      }catch{
        stop();
        if(!signal.aborted)complete('Nothing submitted. '+(issue() || failure));
      }
    };
    submit.onclick=async()=>{
      if(phase!=='signed')return;
      phase='checking';
      submit.disabled=true;
      let attempted=false,checkingProof=false;
      try{
        await navigator.locks.request(key,{ifAvailable:true},async lock=>{
          requireSafe(lock && safe() && !localStorage.getItem(key));
          requireSafe(withinWindow(Date.parse(await checkPending(AbortSignal.any([signal,AbortSignal.timeout(20000)])))));
          requireSafe(safe() && signature && !localStorage.getItem(key));
          if(needsProof){
            checkingProof=true;
            await checkProof(encoded,signature,sender,AbortSignal.any([signal,AbortSignal.timeout(12000)]));
            checkingProof=false;
            requireSafe(safe() && !localStorage.getItem(key));
          }
          localStorage.setItem(key,digest);
          requireSafe(localStorage.getItem(key)===digest);
          attempted=true;
          report('Checking finality. Do not submit again. '+digest);
          try{await send(encoded,signature,digest,AbortSignal.any([signal,AbortSignal.timeout(15000)]))}
          catch{/* A lost response may still mean success. Only retry reads. */}
          signature=undefined;
          for(const delay of [0,1500,3000,5000]){
            if(signal.aborted)return;
            if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
            if(signal.aborted)return;
            try{
              const checkpoint=await verify(AbortSignal.any([signal,AbortSignal.timeout(8000)]));
              if(!signal.aborted)complete('Confirmed at checkpoint '+checkpoint+'. Market paused. '+digest);
              return;
            }catch{/* Wait for indexing. */}
          }
          throw Error('Uncertain');
        });
      }catch{
        if(!signal.aborted)complete(checkingProof?'Sui could not verify the zkLogin proof. No execution requested. Check your Slush session.':attempted?'Uncertain. Do not resubmit. Check '+digest:
          'Submission blocked. Check wallet status and prior attempts.');
      }finally{stop()}
    };
  };
}
