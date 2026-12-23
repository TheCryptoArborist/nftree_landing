import {kindId,readOfficial} from './official-reader.mjs';
import {buildDraft} from '../src/shop-purchase.js';
// Private reconciliation only. The operator supplies independent normalized finality readers.
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {chain} from './pool-sale.mjs';
import {suiLinkSeed,validWallet} from '../public/marketplace/protocol.js';
import {allocation} from '../public/marketplace/allocation.js';
import {encodeTerms} from './shop-terms.mjs';
import {reconcile} from './verify-sale.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const ensure=value=>{if(!value)throw Error('Hold for receipt review')};
const digestPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Called after quote verification, before returning it to a buyer. No signature is stored.
export async function rememberQuote(pool,terms,pins,checkpoint,signature){
 const {packageId}=pins;
 const {tx}=await buildDraft(pins,terms.buyer,terms,signature);
 const fingerprint=kindId(await tx.build({onlyTransactionKind:true}));
 const reference=hash(encodeTerms(terms));
 const result=await pool.query(`INSERT INTO public.nftree_official_quotes(reference,terms,package_id,checkpoint,kind_hash)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[reference,terms,packageId,checkpoint,fingerprint]);
 if(!result.rowCount){
  const {rows:[old]}=await pool.query('SELECT * FROM public.nftree_official_quotes WHERE reference=$1',[reference]);
  ensure(old?.kind_hash===fingerprint&&old.package_id===packageId&&isDeepStrictEqual(old.terms,terms)&&Number(old.checkpoint)===checkpoint);
 }
 return reference;
}

// Both writers run inside the caller's database transaction. No balance update or transfer.
export async function recordSale(db,{digest,channel,quote=null,listing=null,buyer,recipient,price,payment,time}){
 ensure(validWallet(buyer)&&digestPattern.test(digest)&&digestPattern.test(payment));
 ensure(recipient===null||(validWallet(recipient)&&recipient!==buyer));
 const {referral}=allocation(price,recipient!==null);
 const saved=await db.query(`INSERT INTO public.nftree_verified_sales
  (digest,channel,quote,listing,buyer,recipient,gross_mist,referral_mist,payment,settled_at)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(digest) DO NOTHING`,
  [digest,channel,quote,listing,buyer,recipient,price,referral,payment,time]);
 if(!saved.rowCount){
  const {rows:[old]}=await db.query('SELECT * FROM public.nftree_verified_sales WHERE digest=$1',[digest]);
  ensure(old?.payment===payment&&old.channel===channel&&old.quote===quote&&old.listing===listing&&
    old.buyer===buyer&&old.recipient===recipient&&String(old.gross_mist)===price&&
    old.settled_at.getTime()===new Date(time).getTime());
  return 'already-recorded';
 }
 if(recipient!==null){
  await db.query(`INSERT INTO public.nftree_referral_commissions
   (network,transaction_id,event_index,code,recipient,asset,decimals,amount_atomic,settled_at)
   VALUES('sui:mainnet',$1,0,$2,$3,'0x2::sui::SUI',9,$4,$5)`,
   [digest,hash(suiLinkSeed(recipient)),recipient,referral,time]);
 }
 return 'recorded';
}

export async function officialReceipt({pool,read,witness,pins},digest){
 ensure(digestPattern.test(digest)&&read!==witness);
 const [a,b]=await Promise.all([readOfficial(pool,read,digest),readOfficial(pool,witness,digest)]);
 ensure(a&&isDeepStrictEqual(a,b)&&a.chain===chain&&a.packageId===pins.packageId&&
  a.sale?.generation===pins.generation&&Number.isSafeInteger(a.checkpoint)&&Number.isSafeInteger(a.time));
 const reference=hash(encodeTerms(a.sale));
 const {rows:[row]}=await pool.query('SELECT * FROM public.nftree_official_quotes WHERE reference=$1',[reference]);
 ensure(row&&row.package_id===a.packageId&&isDeepStrictEqual(row.terms,a.sale)&&
   a.checkpoint>Number(row.checkpoint)&&a.time>=row.terms.expires-90000&&a.time<row.terms.expires);
 return reconcile(row.terms,digest,async()=>a,async(listing,tx,order)=>{
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   const state=await recordSale(db,{digest:tx,channel:'official',listing,quote:reference,buyer:order.buyer,
    recipient:order.recipient,price:order.price,payment:tx,time:new Date(a.time)});
   await db.query('COMMIT');
   return state;
  }catch(error){
   await db.query('ROLLBACK');
   throw error;
  }finally{db.release()}
 });
}
