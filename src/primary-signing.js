import {permitted} from './primary-publication.js';
import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {bcs} from '@mysten/sui/bcs';
import {fromBase64,toBase64,toHex} from '@mysten/sui/utils';
import {isValidTransactionSignature} from '@mysten/sui/verify';
import {projectAdmin} from '../public/marketplace/payout-proof.js';

export const chain='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
export const budget=2000000000;
const network='sui:mainnet';
function requireValid(ok){if(!ok)throw Error('Transaction review failed');}

export function audit(bytes,moduleBytes,epoch,nonce){
  const {sender,gasData:g,expiration,kind}=bcs.TransactionData.parse(bytes).V1;
  const v=expiration.ValidDuring;
  requireValid(sender===projectAdmin && g.owner===sender && !g.payment.length &&
    g.budget===String(budget) && g.price===String(epoch.referenceGasPrice) && BigInt(g.price)>0n);
  requireValid(v.chain===chain && v.nonce===nonce && v.minEpoch===String(epoch.epochId) &&
    v.maxEpoch===String(BigInt(epoch.epochId)+1n) && v.minTimestamp==null && v.maxTimestamp==null);
  const {commands,inputs}=kind.ProgrammableTransaction;
  requireValid(inputs.length===1 && '0x'+toHex(fromBase64(inputs[0].Pure.bytes))===sender && commands.length===2);
  const pub=commands[0].Publish,send=commands[1].TransferObjects;
  requireValid(pub.modules.length===1 && pub.modules[0]===moduleBytes.trim() &&
    pub.dependencies.length===2 && pub.dependencies.every((id,i)=>BigInt(id)===BigInt(i+1)));
  const result=send.objects[0];
  requireValid(send.address.Input===0 && send.objects.length===1 &&
    result.NestedResult?.[0]===0 && result.NestedResult[1]===0);
  return TransactionDataBuilder.getDigestFromBytes(bytes);
}

export function compatible(wallet,account){
  return /^Slush(?: |$)/i.test(wallet?.name) && account?.address===projectAdmin && account.chains.includes(network) &&
    wallet?.accounts?.some(a=>a.address===projectAdmin && a.chains.includes(network)) &&
    wallet.features['sui:signTransaction']?.version==='2.0.0' &&
    typeof wallet.features['sui:signTransaction'].signTransaction==='function';
}

// Signing also requires the pinned digest and a live review. No URL, storage or UI override.
const signingApproved=true;
export async function prepareSigning(bytes,digest,validUntil){
  const encoded=toBase64(bytes);
  const json=await Transaction.from(fromBase64(encoded)).toJSON();
  requireValid(toBase64(await Transaction.from(json).build())===encoded);
  let used=false;
  return async function sign(wallet,account,sessionValid,signal){
    const allowed=()=>signingApproved && permitted(digest) && !signal.aborted && sessionValid() && Date.now()<validUntil &&
      location.origin==='https://admin.nftree.net' && window.top===window && compatible(wallet,account);
    requireValid(!used && allowed() && TransactionDataBuilder.getDigestFromBytes(fromBase64(encoded))===digest);
    used=true;
    const signed=await wallet.features['sui:signTransaction'].signTransaction({
      account,chain:network,transaction:{toJSON:async()=>{requireValid(allowed());return json}},signal
    });
    requireValid(allowed() && signed.bytes===encoded &&
      await isValidTransactionSignature(fromBase64(encoded),signed.signature,{address:projectAdmin}) && allowed());
    // Only the verified bytes and signature, held in memory until confirmation or expiry.
    return Object.freeze({bytes:encoded,signature:signed.signature});
  };
}
