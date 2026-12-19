-- Emergency forward migration for an UNUSED ledger only. Never use CASCADE.
DO $undo$
BEGIN
 IF current_setting('transaction_isolation') <> 'read committed' THEN
   RAISE EXCEPTION 'Rollback requires read committed isolation';
 END IF;
 PERFORM set_config('lock_timeout','2s',true);
 LOCK TABLE public.nftree_primary_receipts,public.nftree_pool_reviews,
   public.nftree_pool_receipts,public.nftree_sold_originals IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT FROM public.nftree_pool_reviews) OR EXISTS(SELECT FROM public.nftree_pool_receipts)
   OR EXISTS(SELECT FROM public.nftree_primary_receipts p FULL JOIN public.nftree_sold_originals s USING(item)
             WHERE p.item IS NULL OR s.item IS NULL) THEN
   RAISE EXCEPTION 'Ledger in use or inconsistent. Preserve data and repair forward.';
 END IF;
 DROP TRIGGER nftree_claim_selected ON public.nftree_primary_receipts;
 DROP TRIGGER nftree_protect_selected_item ON public.nftree_primary_receipts;
 DROP TABLE public.nftree_pool_receipts;
 DROP TABLE public.nftree_pool_reviews;
 DROP TABLE public.nftree_sold_originals;
 DROP FUNCTION public.nftree_match_pool_credit();
 DROP FUNCTION public.nftree_guard_pool();
 DROP FUNCTION public.nftree_claim_original();
END;
$undo$;
