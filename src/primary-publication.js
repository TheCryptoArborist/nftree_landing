import {isValidTransactionDigest,fromBase64} from '@mysten/sui/utils';
import {TransactionDataBuilder} from '@mysten/sui/transactions';
import {isValidTransactionSignature} from '@mysten/sui/verify';
import {projectAdmin} from '../public/marketplace/payout-proof.js';

// One reviewed publication. Any replacement requires a separate approval.
// Never derive permission from the browser, query parameters or a wallet response.
export const permit=Object.freeze({
  digest:'CkKpztuRFSiczx6KwrFJhPrRBJ9d1vq2VEG4f5sT8JKb',nonce:1375718280,until:Date.parse('2026-12-21T12:00:00Z')
});
export function permitted(digest){
  return !!permit && digest===permit.digest && isValidTransactionDigest(digest) &&
    Date.now()<permit.until && location.origin==='https://admin.nftree.net' && window.top===window;
}
const key='nftree:primary:mainnet:publication:v1';
export function previous(){
  const value=localStorage.getItem(key);
  if(value!==null && !isValidTransactionDigest(value))throw Error('Invalid publication history');
  return value;
}
function check(ok){if(!ok)throw Error('Publication blocked')}

// This workflow never retries a write. A timeout may mean the node accepted it.
export async function submitOnce({digest,valid,preflight,send}){
  check(navigator.locks && valid());
  return navigator.locks.request(key,{ifAvailable:true},async lock=>{
    check(lock && valid() && previous()===null);
    await preflight();
    check(valid() && previous()===null);
    localStorage.setItem(key,digest);
    check(previous()===digest && valid());
    await send();
  });
}
export async function verifyAfter(digest,signal,verify){
  for(const delay of [0,1500,3000,6000]){
    signal.throwIfAborted();
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    signal.throwIfAborted();
    try{
      return await verify(digest,AbortSignal.any([signal,AbortSignal.timeout(10000)]));
    }catch{signal.throwIfAborted()}
  }
  throw Error('Unverified publication');
}

export async function broadcast(signed,digest,signal,valid){
  if(!permit)throw Error("Submission disabled");
  check(permitted(digest) && previous()===digest);
  const bytes=fromBase64(signed.bytes);
  check(TransactionDataBuilder.getDigestFromBytes(bytes)===digest &&
    await isValidTransactionSignature(bytes,signed.signature,{address:projectAdmin}));
  check(permitted(digest) && valid() && previous()===digest && !signal.aborted);
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      query:'mutation Publish($bytes:Base64!,$sigs:[Base64!]!){executeTransaction(transactionDataBcs:$bytes,signatures:$sigs){effects{transaction{digest}}}}',
      variables:{bytes:signed.bytes,sigs:[signed.signature]}
    }),
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),credentials:'omit',
    cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'
  });
  check(response.ok);
  const {data,errors}=await response.json();
  check(!errors?.length && data?.executeTransaction?.effects?.transaction?.digest===digest);
}
