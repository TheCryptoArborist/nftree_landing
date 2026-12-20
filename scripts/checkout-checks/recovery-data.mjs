// Exact durable settlement scope, in foreign-key order. No ephemeral challenge or rate-limit data.
export const tables=['affiliates','referral_wallets','attribution','buyer_bindings','primary_reviews',
 'primary_orders','primary_receipts','referral_commissions','payout_evidence','settlement_cursor']
 .map(s=>'nftree_'+s);
export const limit=8*1024*1024;
export function requireTrue(v){if(!v)throw Error('Recovery check held')}

export async function inventory(db){
 const out=[];
 let total=0;
 for(const table of tables){
  const {rows:[meta]}=await db.query(`SELECT c.relkind,c.relrowsecurity,
   jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull)
    ORDER BY a.attnum)::text AS columns FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
   WHERE c.oid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped GROUP BY c.oid,c.relkind,c.relrowsecurity`,['public.'+table]);
  requireTrue(meta?.relkind==='r'&&meta.relrowsecurity===false);
  const {rows:[sizes]}=await db.query(`SELECT count(*)::int AS n,
   coalesce(sum(octet_length(to_jsonb(t)::text)),0)::text AS bytes FROM public.${table} t`);
  total+=Number(sizes.bytes)+sizes.n*2;
  requireTrue(total<=limit);
  // PostgreSQL serializes to text so JS never rounds numeric values or timestamps.
  const {rows:[r]}=await db.query(`SELECT coalesce(jsonb_agg(to_jsonb(t)
   ORDER BY to_jsonb(t)::text COLLATE "C"),'[]'::jsonb)::text AS payload FROM public.${table} t`);
  out.push({table,columns:meta.columns,count:sizes.n,payload:r.payload});
 }
 return out;
}
