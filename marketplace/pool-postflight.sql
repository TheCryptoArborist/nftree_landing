-- Expected immediately after a schema-only release: zero reviews, receipts and mismatches.
WITH source AS (
 SELECT item FROM public.nftree_primary_receipts UNION ALL SELECT item FROM public.nftree_pool_receipts
), differences AS (
 (SELECT item FROM source EXCEPT ALL SELECT item FROM public.nftree_sold_originals)
 UNION ALL
 (SELECT item FROM public.nftree_sold_originals EXCEPT ALL SELECT item FROM source)
)
SELECT (SELECT count(*) FROM public.nftree_pool_reviews) AS reviews,
 (SELECT count(*) FROM public.nftree_pool_receipts) AS receipts,
 (SELECT count(*) FROM public.nftree_primary_receipts) AS selected_sales,
 (SELECT count(*) FROM public.nftree_sold_originals) AS claims,
 (SELECT count(*) FROM differences) AS mismatches,
 (SELECT count(*) FROM public.nftree_referral_commissions) AS credits,
 (SELECT count(*) FROM public.nftree_effective_bindings) AS bindings,
 (SELECT count(*) FROM pg_trigger WHERE tgenabled='O' AND tgrelid IN
 ('public.nftree_primary_receipts'::regclass,'public.nftree_pool_reviews'::regclass,
  'public.nftree_pool_receipts'::regclass,'public.nftree_sold_originals'::regclass)
 AND tgname IN ('nftree_claim_pool','nftree_claim_selected','nftree_review_once','nftree_payment_once',
 'nftree_protect_claim','nftree_protect_selected_item','nftree_pool_credit',
 'nftree_pool_reviews_keep','nftree_pool_receipts_keep','nftree_claims_keep')) AS enabled_triggers;
