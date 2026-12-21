import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {fromBase64,toBase64} from '@mysten/sui/utils';
import {checkLocal,checkProof} from './payout-verification.js';
import {admin} from '../public/marketplace/admin/model.js';

const original='0xd9e8d79508193e4a1836171c40ca9a601a15101047fe5b1d041e3ed82d493f3e';
const network='sui:mainnet';
const key='nftree:listing:'+original;
const requireSafe=ok=>{if(!ok)throw Error('Pilot blocked')};

async function submitOnce(value,signature,signal){
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    signal,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      query:'mutation ListOriginal($data:Base64!,$sigs:[Base64!]!){executeTransaction(transactionDataBcs:$data,signatures:$sigs){effects{transaction{digest}}}}',
      variables:{data:value,sigs:[signature]}
    })
  });
  requireSafe(response.ok);
  // Finality always comes from the independent receipt and market read below.
}

export function bindPilot(opens,closes){
  requireSafe(Number.isSafeInteger(opens) && Number.isSafeInteger(closes) &&
    closes>opens && closes-opens<=1800000);
  const open=now=>now>=opens && now<closes;
  return Object.freeze({opens,closes,open,attach});
  function attach({item,price,wallet,result,signal,current,details,add,status}){
    const {digest,value,listing,expiry,recheck,verify,time}=result;
    const account=wallet?.accounts?.find(a=>a.address===admin && a.chains.includes(network));
    const adapter=wallet?.features?.['sui:signTransaction'];
    const validAdapter=a=>a?.version==='2.0.0' && typeof a.signTransaction==='function';
    const say=text=>{if(!signal.aborted)status.textContent=text};
    function guard(){
      requireSafe(location.origin==='https://admin.nftree.net' && location.pathname==='/marketplace/admin/' &&
        window.top===window && !signal.aborted && current() && open(Date.now()) && open(time) &&
        expiry===closes && Date.now()-time<120000 && listing?.revision==='1' &&
        listing.item.id===original && listing.fixed===false &&
        item.id===original && item.number==='2501' && price==='25000000000' && listing.price===price &&
        /^Slush\b/i.test(wallet?.name) && account?.address===admin && validAdapter(adapter) &&
        validAdapter(wallet.features['sui:signTransaction']) && wallet.accounts.some(a=>
          a.address===admin && a.chains.includes(network)) && navigator.locks?.request);
    }
    try {
      guard();
      const prior=localStorage.getItem(key);
      if(prior!==null)return say('Prior attempt. Check the receipt only. '+prior);
    } catch {return say('Signing blocked. Check Slush, 45C4, browser support and the window.')}
    const bytes=fromBase64(value);
    const label=add(details,'label','Enter the last six digest characters');
    const suffix=add(label,'input');
    suffix.maxLength=6;
    suffix.autocomplete='off';
    const sign=add(details,'button','Sign #2501 with Slush');
    const submit=add(details,'button','Submit listing · Up to 0.01 SUI');
    let phase='ready',signature,needsProof;
    const matches=()=>suffix.value===digest.slice(-6);
    sign.disabled=submit.disabled=true;
    suffix.oninput=()=>{sign.disabled=phase!=='ready'||!matches()};
    const close=()=>{
      phase='closed';
      signature=undefined;
      sign.disabled=submit.disabled=suffix.disabled=true;
      sign.onclick=submit.onclick=suffix.oninput=null;
    };
    signal.addEventListener('abort',close,{once:true});
    const timeout=ms=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);
    async function fresh(){
      guard();
      requireSafe(matches() && localStorage.getItem(key)===null);
      const checkpointTime=await recheck(timeout(18000));
      guard();
      requireSafe(open(checkpointTime) && matches() && localStorage.getItem(key)===null &&
        TransactionDataBuilder.getDigestFromBytes(bytes)===digest);
    }
    sign.onclick=async()=>{
      if(phase!=='ready'||!matches())return;
      phase='checking';
      suffix.disabled=sign.disabled=true;
      try {
        const json=await Transaction.from(bytes).toJSON();
        requireSafe(toBase64(await Transaction.from(json).build())===value);
        await fresh();
        const signed=await adapter.signTransaction({account,chain:network,signal,
          transaction:{toJSON:async()=>{guard();return json}}});
        guard();
        requireSafe(signed.bytes===value && localStorage.getItem(key)===null);
        needsProof=await checkLocal(bytes,signed.signature,admin);
        guard();
        signature=signed.signature;
        phase='signed';
        submit.disabled=false;
        say('Signed only. Check #2501, 25 SUI and the gas limit before submitting.');
      } catch {close();say('Signing stopped. Nothing submitted. Refresh the review.')}
    };
    submit.onclick=async()=>{
      if(phase!=='signed')return;
      phase='submitting';
      submit.disabled=true;
      let attempted=false;
      try {
        await navigator.locks.request(key,{ifAvailable:true},async lock=>{
          requireSafe(lock && signature);
          guard();
          if(needsProof)await checkProof(value,signature,admin,timeout(12000));
          await fresh();
          localStorage.setItem(key,digest);
          requireSafe(localStorage.getItem(key)===digest);
          attempted=true;
          say('Checking receipt. Do not submit again. '+digest);
          try {await submitOnce(value,signature,timeout(15000))}catch{/* Never retry a write. */}
          signature=undefined;
          for(const delay of [0,1500,3000,5000]){
            if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
            if(signal.aborted)return;
            try {
              const receipt=await verify(timeout(8000));
              requireSafe(receipt?.recorded && receipt.digest===digest);
              say('Verified #2501 in marketplace custody at checkpoint '+receipt.cp+'. Market paused. '+digest);
              return;
            }catch{/* Retry reads only. */}
          }
          throw Error('Receipt unavailable');
        });
      }catch{say(attempted?'Uncertain. Do not resubmit. Check '+digest:'Submission blocked. Check for a prior attempt.')}
      finally{close()}
    };
  }
}
