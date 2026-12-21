import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {isValidTransactionSignature} from '@mysten/sui/verify';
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
    let phase='review',signature;
    const safe=()=>withinWindow() && current() && !signal.aborted && location.origin==='https://admin.nftree.net' &&
      window.top===window && location.pathname==='/confirm' && /^Slush\b/i.test(wallet?.name) &&
      account && wallet.accounts.some(a=>a.address===sender && a.chains.includes(network)) &&
      wallet.features['sui:signTransaction']===adapter && adapter?.version==='2.0.0' &&
      typeof adapter.signTransaction==='function' && !!navigator.locks;
    if(!withinWindow())return report("Confirmation window closed.");
    if(!safe())return report('This role requires the matching Slush mainnet account and separate signing.');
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
      try{
        requireSafe(safe() && !localStorage.getItem(key));
        requireSafe(withinWindow(Date.parse(await checkPending(AbortSignal.any([signal,AbortSignal.timeout(20000)])))));
        requireSafe(safe() && !localStorage.getItem(key));
        const signed=await adapter.signTransaction({account,chain:network,signal,
          transaction:{toJSON:async()=>{requireSafe(safe());return json}}});
        requireSafe(safe() && signed.bytes===encoded &&
          await isValidTransactionSignature(bytes,signed.signature,{address:sender}) && safe());
        signature=signed.signature;
        phase='signed';
        submit.disabled=false;
        report('Signed only. Check the digest and gas before submitting.');
      }catch{
        stop();
        if(!signal.aborted)report('Signing stopped. Nothing submitted. Refresh the review.');
      }
    };
    submit.onclick=async()=>{
      if(phase!=='signed')return;
      phase='checking';
      submit.disabled=true;
      let attempted=false;
      try{
        await navigator.locks.request(key,{ifAvailable:true},async lock=>{
          requireSafe(lock && safe() && !localStorage.getItem(key));
          requireSafe(withinWindow(Date.parse(await checkPending(AbortSignal.any([signal,AbortSignal.timeout(20000)])))));
          requireSafe(safe() && signature && !localStorage.getItem(key));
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
        if(!signal.aborted)report(attempted?'Uncertain. Do not resubmit. Check '+digest:
          'Submission blocked. Check wallet status and prior attempts.');
      }finally{stop()}
    };
  };
}
