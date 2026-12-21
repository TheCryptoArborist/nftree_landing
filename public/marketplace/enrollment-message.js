import {market,listing,id} from './paused-listing.js?v=2';
import {validWallet,validCode} from './protocol.js';
import {destinations} from './allocation.js';
import {admin} from './admin/model.js';
const ok=x=>{if(!x)throw Error('Enrollment on hold')};
export function consentText(policy){
 const {buyer,recipient,mode,until,nonce}=policy;
 ok(validWallet(buyer)&&BigInt(buyer)!==0n&&![admin,...destinations].includes(buyer));
 ok(validCode(nonce)&&Number.isSafeInteger(until)&&until>Date.now()&&until<=Date.now()+900000);
 ok(mode==='direct'?recipient===null:mode==='referred'&&validWallet(recipient)&&
    recipient!==buyer&&BigInt(recipient)!==0n);
 return ['NFTree.net | Sui mainnet | First marketplace enrollment',
  'Pilot listing #2501 at 25 SUI. Enrollment applies across this marketplace.',
  'Buyer '+buyer,'Marketplace '+market,'Listing '+listing,'NFT '+id,
  'Generation 1 | Revision 1 | Expected serial 2',
  mode==='direct'?'I request temporary direct enrollment with no referral until the deadline.':
  'I consent to permanent on-chain enrollment with my existing referrer '+recipient+
  '. Eligible sales pay 4% from the sale price. The referral survives the deadline.',
  'My enrollment will be public. This message does not authorize a purchase or payment.',
  'Deadline '+new Date(until).toISOString(),'Request '+nonce].join('\n');
}

export function adminText(receipt,time){
 if(!/^NFT2501[.]\d{13}[.][a-f0-9]{64}[.][a-f0-9]{64}$/.test(receipt) ||
   !Number.isSafeInteger(time)||Math.abs(Date.now()-time)>60000||Number(receipt.split('.')[1])<=Date.now())throw Error('Expired or invalid receipt');
 return ['https://admin.nftree.net | Read-only buyer consent check',admin,
   'NFTree #2501 · 25 SUI · Verify existing 4% referral only.',
   'No enrollment, payment or transfer.', 'Request '+receipt.split('.')[2],new Date(time).toISOString()].join('\n');
}
