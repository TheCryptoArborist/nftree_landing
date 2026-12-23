import {preview} from './preview-release.js';
import {market,listing,id} from './paused-listing.js?v=2';
import {validWallet,validCode,SUI_NETWORK} from './protocol.js';
import {allocation} from './allocation.js';

export function reviewMessage({wallet,nonce,expires}){
  if(!validWallet(wallet) || !BigInt(wallet) || !validCode(nonce) ||
    !Number.isSafeInteger(expires) || expires<=Date.now() || expires>Date.now()+120000)
    throw Error('Invalid or expired review');
  return ['NFTree.net | Read-only checkout review for #2501',
    'https://nftree.net/marketplace/ · Sui mainnet · 25 SUI',
    'Check my existing referral and marketplace eligibility only.',
    'No payment, transfer, registration or referral change.',
    'Buyer '+wallet,'Market '+market,'Listing '+listing,'NFT '+id,
    'Revision 1 · Generation '+preview.generation,'Request '+nonce,'Expires '+new Date(expires).toISOString()].join('\n');
}

export function checkBuyerReview(ticket,result){
  reviewMessage(ticket);
  if(result.network!==SUI_NETWORK || result.payments!==false || result.paused!==true ||
    !Number.isSafeInteger(result.checkpoint) || result.checkpoint<=0 ||
    result.buyer!==ticket.wallet || result.nonce!==ticket.nonce || result.market!==market ||
    result.listing!==listing || result.id!==id || result.price!=='25000000000' ||
    result.revision!=='1' || result.generation!==preview.generation || !Number.isSafeInteger(result.expires) ||
    result.expires<=Date.now() || result.expires>ticket.expires ||
    !['referred','direct','pending','referralPending','hold'].includes(result.status)) throw Error('Review unavailable');
  const referred=result.status==='referred';
  if(referred ? !validWallet(result.recipient) || !BigInt(result.recipient) || result.recipient===ticket.wallet
    : result.recipient!==null) throw Error('Invalid destination');
  const split=['direct','referred'].includes(result.status)?allocation(result.price,referred):null;
  if(split ? Object.keys(split).some(k=>result.split?.[k]!==split[k]) : result.split!==null)
    throw Error('Invalid amounts');
  return result;
}
