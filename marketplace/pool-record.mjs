import {witnessedSale} from './pool-sale.mjs';
function ensure(v){if(!v)throw Error('Hold pool purchase for review')}
// Only server-owned reader and signature verifier dependencies reach this boundary.
export async function recordVerifiedReceipt({db,client,read,witness,validator},digest,firstCheckpoint,verify){
 ensure(Number.isSafeInteger(firstCheckpoint)&&firstCheckpoint>0&&typeof verify==='function');
 ensure(validator===undefined||(!read&&!witness&&typeof validator?.sale==='function'));
 const sale=validator===undefined?await witnessedSale(read,witness,digest):await validator.sale(digest);
 const {rows:[r]}=await db.query('SELECT * FROM nftree_pool_reviews WHERE digest=$1',[digest]);
 ensure(sale.digest===digest&&sale.sequence>=firstCheckpoint&&r?.proof&&r.network==='sui:mainnet'&&r.digest===digest&&r.accepted_at&&r.expires_at&&r.buyer===sale.buyer&&r.pool_id===sale.pool&&
  +r.accepted_at<Date.parse(sale.time)&&Date.parse(sale.time)<=+r.expires_at);
 if(validator)ensure(r.code&&r.recipient&&r.recipient!==r.buyer);
 await verify(db,client,r,r.proof);
 const result=await db.query(`INSERT INTO nftree_pool_receipts(digest,item,coin,sale)
 VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(digest) DO NOTHING`,
 [digest,sale.item,sale.coin.objectId,JSON.stringify(sale)]);
 const {rows:[receipt]}=await db.query(`SELECT payment_digest FROM nftree_pool_receipts
 WHERE digest=$1 AND sale=$2::jsonb`,[digest,JSON.stringify(sale)]);
 ensure(receipt);
 return {sale,receipt,recipient:r.recipient,created:result.rowCount===1};
}
