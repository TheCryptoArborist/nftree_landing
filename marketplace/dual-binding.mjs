// Private, read-only adapter. No wallet signing, transaction execution or public handler.
// A missing row is not evidence of a direct sale. Only permanent proofs can be imported.
import {verifyEnrollment} from './enrollment.mjs';
import {validWallet,validCode,suiLinkSeed} from '../public/marketplace/protocol.js';
import {sha256} from '@noble/hashes/sha2.js';
import {toHex} from '@mysten/sui/utils';

function requireValid(ok){if(!ok)throw Error('Hold referral for review')}
export async function verifiedMember(db,client,buyer){
  requireValid(validWallet(buyer)&&buyer!=='0x'+'0'.repeat(64));
  const {rows}=await db.query(`SELECT t.permanent,t.code,t.root_wallet,w.address,a.wallet
    FROM nftree_effective_bindings t
    LEFT JOIN nftree_referral_wallets w USING(network,code)
    LEFT JOIN nftree_affiliates a USING(code)
    WHERE t.network='sui:mainnet' AND t.buyer=$1`,[buyer]);
  requireValid(rows.length===1);
  const {permanent,code,root_wallet, address:recipient,wallet}=rows[0];
  requireValid(permanent===true && validCode(code) && validWallet(root_wallet) &&
    validWallet(recipient) && recipient===wallet && BigInt(recipient)!==0n &&
    buyer!==recipient && root_wallet!==recipient &&
    toHex(sha256(new TextEncoder().encode(suiLinkSeed(recipient))))===code);
  const root=await verifyEnrollment(db,client,buyer,code,recipient);
  requireValid(root===root_wallet);
  return Object.freeze({buyer,root,recipient});
}

// Load again before the developer confirms. Chain state must be read by the
// operator from the pinned market. No untrusted web request supplies this state.
export async function planMembers(db,client,buyer,readMember){
  const member=await verifiedMember(db,client,buyer);
  const ordered=member.root===buyer?[member]:[await verifiedMember(db,client,member.root),member];
  const pending=[];
  for(const row of ordered){
    requireValid(row.root===member.root&&row.recipient===member.recipient);
    const existing=await readMember(row.buyer);
    if(existing===null){pending.push(row);continue}
    requireValid(existing?.buyer===row.buyer);
    if(existing.recipient===null&&existing.root===row.buyer){pending.push(row);continue}
    requireValid(existing.root===row.root&&existing.recipient===row.recipient);
  }
  return pending;
}

// Re-read the permanent proof and the pending on-chain terms for a second
// operator. Returns a review record only. A live market reader is not wired.
export async function reviewConfirmation(db,client,buyer,readMember,readNomination,market,now){
  requireValid(validWallet(market)&&Number.isSafeInteger(now)&&now>0);
  const plan=await planMembers(db,client,buyer,readMember);
  requireValid(plan.length===1&&plan[0].buyer===buyer);
  const row=plan[0],p=await readNomination(buyer);
  requireValid(p?.market===market&&p.buyer===buyer&&p.root===row.root&&p.recipient===row.recipient&&
    p.generation===p.currentGeneration&&Number.isSafeInteger(p.generation)&&p.generation>0&&
    Number.isSafeInteger(p.serial)&&p.serial>0&&Number.isSafeInteger(p.until)&&
    now<p.until&&p.until-now<=86400000);
  return Object.freeze({market,action:'confirm_member',row,until:p.until,serial:p.serial});
}
