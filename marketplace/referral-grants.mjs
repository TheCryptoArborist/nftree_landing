// Exact grants in the reviewed Release 2 migration. '*' means a relation-level
// grant, which is deliberately distinct from a list of column-level grants.
const grants={
 gateway:{
  effective_bindings:'SELECT', referral_wallets:'SELECT', affiliates:'SELECT', buyer_bindings:'SELECT',
  pool_receipts:'SELECT:digest,sale,payment_digest',
  login_challenges:'SELECT INSERT DELETE',
  referral_sessions:'SELECT INSERT:token_hash,buyer,expires DELETE UPDATE:requests',
  service_limits:'SELECT INSERT DELETE UPDATE:hits',
  official_quotes:'SELECT INSERT',
  pool_reviews:'SELECT INSERT:digest,nonce,buyer,pool_id,code,recipient,expires_at UPDATE:proof,accepted_at',
  distribution_queue:'SELECT INSERT:digest,checkpoint UPDATE:digest',
  treasury_approvals:'SELECT INSERT:digest,authority,nonce,message,expires UPDATE:nonce,message,expires,proof,approved_at'
 },
 worker:{
  pool_reviews:'SELECT',official_quotes:'SELECT',treasury_approvals:'SELECT',
  distribution_queue:'SELECT UPDATE:prepared_at,proposed_payment',
  pool_receipts:'SELECT INSERT:digest,item,coin,sale UPDATE:payment_digest,settled_at',
  verified_sales:'SELECT INSERT',sold_originals:'SELECT INSERT',referral_commissions:'SELECT INSERT'
 },
 report:{r2_status:'SELECT'}
};
export function expectedGrants(role){
 return Object.entries(grants[role]).flatMap(([name,rights])=>rights.split(' ').flatMap(right=>{
  const [privilege,columns='*']=right.split(':');
  return columns.split(',').map(column=>'nftree_'+name+':'+privilege+':'+column);
 }));
}
// Compare both directions in the same PostgreSQL statement as the identity audit.
// No business records or supplied role names are interpolated into the SQL.
export const exactGrants=`NOT EXISTS (
 WITH actual AS (
  SELECT c.relname||':'||a.privilege_type||':*' AS permission
  FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
  WHERE c.relnamespace='public'::regnamespace AND a.grantee=$3::text::regrole
  UNION ALL
  SELECT c.relname||':'||a.privilege_type||':'||col.attname
  FROM pg_class c JOIN pg_attribute col ON col.attrelid=c.oid
  CROSS JOIN LATERAL aclexplode(col.attacl) a
  WHERE c.relnamespace='public'::regnamespace AND a.grantee=$3::text::regrole
 ), expected AS (SELECT unnest($5::text[]) AS permission)
 SELECT 1 FROM expected FULL JOIN actual USING(permission)
 WHERE expected.permission IS NULL OR actual.permission IS NULL
)`;
