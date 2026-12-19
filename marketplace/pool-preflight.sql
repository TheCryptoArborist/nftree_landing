-- Read-only inventory. Review counts and permissions before requesting installation.
SELECT current_setting('transaction_isolation') AS isolation,
 has_schema_privilege('public','CREATE') AS can_create,
 has_table_privilege('public.nftree_primary_receipts','TRIGGER') AS can_trigger,
 has_table_privilege('public.nftree_referral_wallets','REFERENCES') AS can_reference,
 to_regclass('public.nftree_pool_reviews') AS reviews,
 to_regclass('public.nftree_pool_receipts') AS receipts,
 to_regclass('public.nftree_sold_originals') AS claims,
 to_regprocedure('public.nftree_claim_original()') AS claim_function,
 to_regprocedure('public.nftree_guard_pool()') AS guard_function,
 to_regprocedure('public.nftree_match_pool_credit()') AS credit_function,
 (SELECT count(*) FROM public.nftree_primary_receipts) AS selected_sales,
 (SELECT count(*) FROM public.nftree_primary_receipts WHERE item !~ '^0x[a-f0-9]{64}$') AS invalid_ids,
 (SELECT count(*) FROM public.nftree_referral_commissions) AS credits,
 (SELECT count(*) FROM public.nftree_effective_bindings) AS bindings,
 (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.nftree_primary_receipts'::regclass
    AND tgname IN ('nftree_claim_selected','nftree_protect_selected_item')) AS conflicting_triggers;
