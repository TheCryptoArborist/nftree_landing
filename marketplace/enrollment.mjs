import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { SUI_NETWORK, proofText, validWallet as address } from '../public/marketplace/protocol.js';

// Reconstruct the enrollment text. An expiry bounds the enrollment request,
// not the lifetime of a correctly signed, recorded referral.
export async function verifyEnrollment(db,client,buyer,code,recipient) {
  const {rows} = await db.query(`SELECT p.* FROM nftree_buyer_bindings b
    JOIN nftree_buyer_bindings p ON p.network=b.network AND p.buyer IN (b.buyer,b.root_wallet)
    WHERE b.network='sui:mainnet' AND b.buyer=$1`,[buyer]);
  const member=rows.find(x=>x.buyer===buyer);
  const root=rows.find(x=>x.buyer===member?.root_wallet);
  if (!root || !address(root.buyer) || root.root_wallet!==root.buyer ||
      rows.length!==(root.buyer===buyer ? 1 : 2)) throw Error('Missing enrollment');
  for (const row of rows) {
    const link=row.buyer!==root.buyer;
    const expires=/^Expires (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/m.exec(row.message)?.[1];
    if (!expires || !(Date.parse(expires)>new Date(row.confirmed_at).getTime()) ||
        row.root_network!==SUI_NETWORK || row.code!==code || row.recipient!==recipient ||
        row.buyer===recipient || row.root_wallet!==root.buyer ||
        row.message!==proofText({wallet:row.buyer,root:root.buyer,purpose:link?'link':'bind',
          code,recipient,nonce:row.nonce,expires}))
      throw Error('Invalid enrollment');
    const bytes=new TextEncoder().encode(row.message);
    if (!await isValidPersonalMessageSignature(bytes,row.buyer_signature,{address:row.buyer,client}) ||
        (link && !await isValidPersonalMessageSignature(bytes,row.root_signature,{address:root.buyer,client})))
      throw Error('Unverified enrollment');
  }
  return root.buyer;
}
