// One reviewed production build only. No HTTP route, no input from requests.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {getDatabase} from '@netlify/database';

const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const env=process.env;
if(git('log','-1','--format=%s')!=='Install NFTree settlement ledger with payments disabled' ||
   env.NETLIFY!=='true'||env.CONTEXT!=='production'||env.BRANCH!=='main'||
   env.SITE_ID!=='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'||
   env.URL?.replace(/\/$/,'')!=='https://nftree.net'||env.COMMIT_REF!==git('rev-parse','HEAD')||
   git('rev-parse','HEAD:netlify/database/migrations')!=='c8136e2f2caa7bef3386c158e141d52ac909505c'||
   git('rev-parse','HEAD:marketplace/pool-preflight.sql')!=='72f626ca5306aab46ef581b137db6083e669631d')
  throw Error('Wrong deployment or changed preflight inputs');

const baseline=(await readFile('marketplace/pool-preflight.sql','utf8')).trim().replace(/;$/,'');
const query=`WITH inventory AS (
${baseline}
)
SELECT i.*, current_setting('transaction_read_only')='on' AS protected,
 pg_has_role(c.relowner,'USAGE') AS owns_receipts,
 has_language_privilege('plpgsql','USAGE') AS can_use_plpgsql,
 NOT EXISTS (SELECT FROM public.nftree_buyer_bindings b
 LEFT JOIN public.nftree_buyer_bindings root ON root.network=b.root_network AND root.buyer=b.root_wallet
 LEFT JOIN public.nftree_referral_wallets w ON w.code=b.code AND w.network=b.network
 LEFT JOIN public.nftree_affiliates a ON a.code=b.code
 WHERE root.buyer IS NULL OR root.root_wallet<>root.buyer OR root.code<>b.code
 OR b.recipient IS DISTINCT FROM w.address OR b.recipient IS DISTINCT FROM a.wallet
 OR b.buyer=b.recipient) AS valid_anchors,
 NOT EXISTS (SELECT FROM public.nftree_effective_bindings GROUP BY network,buyer HAVING count(*)>1) AS unique_buyers,
 NOT EXISTS (SELECT FROM public.nftree_primary_receipts p
 LEFT JOIN public.nftree_primary_reviews r USING(nonce)
 WHERE r.nonce IS NULL OR r.network<>'sui:mainnet') AS receipt_reviews,
 NOT EXISTS (SELECT FROM public.nftree_referral_commissions k
 LEFT JOIN public.nftree_referral_wallets w ON w.network=k.network AND w.code=k.code
 WHERE k.network='sui:mainnet' AND (k.recipient IS DISTINCT FROM w.address
 OR k.asset<>'0x2::sui::SUI' OR k.decimals<>9 OR k.amount_atomic<=0)) AS valid_credits,
 NOT EXISTS (SELECT FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE n.nspname='public' AND t.relname IN ('nftree_primary_receipts','nftree_primary_reviews',
 'nftree_referral_wallets','nftree_buyer_bindings','nftree_referral_commissions','nftree_affiliates',
 'nftree_attribution') AND t.relrowsecurity) AS complete_visibility,
 to_regclass('public.nftree_pool_expiry') IS NULL AS expiry_name_free
 FROM inventory i JOIN pg_class c ON c.oid='public.nftree_primary_receipts'::regclass`;

async function inspect(){
 const {pool}=getDatabase();
 let db;
 try{
   db=await pool.connect();
   await db.query('BEGIN READ ONLY');
   await db.query("SET LOCAL statement_timeout='8s'");
   await db.query("SET LOCAL lock_timeout='1s'");
   const {rows:[r]}=await db.query(query);
   const ok=['protected','can_create','can_trigger','can_reference','owns_receipts','can_use_plpgsql',
     'valid_anchors','unique_buyers','receipt_reviews','valid_credits','complete_visibility','expiry_name_free'];
   const absent=['reviews','receipts','claims','claim_function','guard_function','credit_function'];
   const issues=[...ok.filter(k=>r[k]!==true),...absent.filter(k=>r[k]!==null)];
   if(r.isolation!=='read committed')issues.push('isolation');
   for(const k of ['invalid_ids','conflicting_triggers'])if(String(r[k])!=='0')issues.push(k);
   return issues;
 } finally {
   try{if(db)await db.query('ROLLBACK')}finally{db?.release(true);await pool.end()}
 }
}
try{
 const issues=await inspect();
 if(issues.length){console.error('Preflight held',issues.join(', '));process.exitCode=1}
 else console.log('NFTree read-only production checks passed and transaction rolled back');
}catch{
 console.error('Production preflight incomplete. Review access and schema before retrying.');
 process.exitCode=1;
}
