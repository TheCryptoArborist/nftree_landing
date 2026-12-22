-- Aggregate readiness only. Run before either proposed migration. No balance or wallet output.
SELECT
 current_setting('transaction_read_only')='on' AS read_only,
 (SELECT rolcreaterole OR rolsuper FROM pg_roles WHERE rolname=current_user) AS can_create_roles,
 NOT EXISTS(SELECT FROM pg_roles WHERE rolname IN ('nftree_r2_gateway','nftree_r2_worker','nftree_r2_report')) AS roles_free,
 to_regclass('public.nftree_r2_status') IS NULL AS view_free,
 has_schema_privilege(current_user,'public','CREATE') AS schema_create,
 has_language_privilege(current_user,'plpgsql','USAGE') AS function_language,
 NOT EXISTS (
   SELECT FROM unnest(ARRAY['nftree_login_challenges','nftree_service_limits','nftree_referral_sessions',
     'nftree_distribution_queue','nftree_treasury_approvals','nftree_verified_sales','nftree_official_quotes']) t(name)
   WHERE to_regclass('public.'||name) IS NOT NULL
 ) AS names_free,
 to_regprocedure('public.nftree_queue_guard()') IS NULL AND
 to_regprocedure('public.nftree_release2_guard()') IS NULL AS functions_free,
 has_schema_privilege(current_user,'public','USAGE WITH GRANT OPTION') AS grant_schema_usage,
 NOT EXISTS (
   SELECT FROM (VALUES
    ('nftree_effective_bindings','SELECT'),('nftree_referral_wallets','SELECT'),
    ('nftree_affiliates','SELECT'),('nftree_buyer_bindings','SELECT'),
    ('nftree_pool_reviews','SELECT'),('nftree_pool_reviews','INSERT'),('nftree_pool_reviews','UPDATE'),
    ('nftree_pool_reviews','REFERENCES'),('nftree_pool_receipts','SELECT'),
    ('nftree_pool_receipts','INSERT'),('nftree_pool_receipts','UPDATE'),
    ('nftree_sold_originals','SELECT'),('nftree_sold_originals','INSERT'),
    ('nftree_referral_commissions','SELECT'),('nftree_referral_commissions','INSERT')
   ) AS needed(tbl,priv)
   WHERE has_table_privilege(current_user,'public.'||tbl,priv||' WITH GRANT OPTION') IS NOT TRUE
 ) AS can_delegate,
 NOT EXISTS (
   SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relname LIKE 'nftree_%' AND c.relrowsecurity
 ) AS no_unreviewed_rls,
 (SELECT count(*)=10 FROM pg_trigger
   WHERE (tgname,tgrelid) IN (
    ('nftree_review_once','public.nftree_pool_reviews'::regclass),
    ('nftree_payment_once','public.nftree_pool_receipts'::regclass),
    ('nftree_pool_credit','public.nftree_pool_receipts'::regclass),
    ('nftree_claim_pool','public.nftree_pool_receipts'::regclass),
    ('nftree_claim_selected','public.nftree_primary_receipts'::regclass),
    ('nftree_protect_claim','public.nftree_sold_originals'::regclass),
    ('nftree_protect_selected_item','public.nftree_primary_receipts'::regclass),
    ('nftree_pool_reviews_keep','public.nftree_pool_reviews'::regclass),
    ('nftree_pool_receipts_keep','public.nftree_pool_receipts'::regclass),
    ('nftree_claims_keep','public.nftree_sold_originals'::regclass)
   ) AND tgenabled IN ('O','A')) AS ledger_guards,
 NOT EXISTS (SELECT FROM public.nftree_sold_originals WHERE item=
 '0xd9e8d79508193e4a1836171c40ca9a601a15101047fe5b1d041e3ed82d493f3e') AS original_available,
 NOT EXISTS (SELECT FROM public.nftree_pool_receipts WHERE payment_digest IS NULL) AS old_payments_clear,
 NOT EXISTS (SELECT FROM public.nftree_effective_bindings GROUP BY network,buyer HAVING count(*)>1) AS unique_bindings;
