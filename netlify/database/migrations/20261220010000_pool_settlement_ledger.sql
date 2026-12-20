-- Schema only. A single atomic statement, even without a wrapper transaction.
-- No network start point, payment authorization, historical credits or grants.
DO $install$
DECLARE
 before_credits bigint;
 before_bindings bigint;
 verification record;
BEGIN
 IF current_setting('transaction_isolation') <> 'read committed' THEN
   RAISE EXCEPTION 'Pool installation requires read committed isolation';
 END IF;
 PERFORM set_config('lock_timeout','2s',true);
 -- Exclude writers before taking the backfill snapshot. Ordinary reads continue.
 LOCK TABLE public.nftree_primary_receipts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 PERFORM transaction_id,event_index,network,code,recipient,asset,decimals,amount_atomic,settled_at
   FROM public.nftree_referral_commissions LIMIT 0;
 PERFORM network,buyer,code,permanent FROM public.nftree_effective_bindings LIMIT 0;

 SELECT count(*) INTO before_credits FROM public.nftree_referral_commissions;
 SELECT count(*) INTO before_bindings FROM public.nftree_effective_bindings;
 CREATE TABLE public.nftree_pool_reviews (
   digest text PRIMARY KEY CHECK(digest ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
   nonce text UNIQUE NOT NULL CHECK(nonce ~ '^[a-f0-9]{64}$'),
   buyer text NOT NULL CHECK(buyer ~ '^0x[a-f0-9]{64}$'),
   pool_id text NOT NULL CHECK(pool_id IN (
     '0x8cb91464eec7ada1af801a439207647d78de66bc0d4f124d6437091745a0163a',
     '0xedd6b2d96968197bc121ad7bed064a43b5ad7d84cbb8b7c00d8fd78bea3e2e4d',
     '0xed43f2ffb52ef542ea2cfccd0358431923460fec8ef659febda111614e20457a',
     '0xfa7b71037b2a8a6bbe36b6cfbccca629f698c767aeb9dad603a0c655adf4de2a')),
   network text NOT NULL DEFAULT 'sui:mainnet' CHECK(network='sui:mainnet'),
   code text, recipient text, expires_at timestamptz NOT NULL,
   created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   proof text CHECK(length(proof)>0), accepted_at timestamptz,
   CHECK ((proof IS NULL)=(accepted_at IS NULL)),
   CHECK ((code IS NULL)=(recipient IS NULL)), CHECK(recipient<>buyer),
   CHECK(recipient<>'0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08'),
   CHECK(isfinite(created_at) AND expires_at>created_at AND expires_at<=created_at+interval '2 minutes'),
   CHECK(accepted_at IS NULL OR (accepted_at>=created_at AND accepted_at<expires_at)),
   FOREIGN KEY(code,network,recipient) REFERENCES public.nftree_referral_wallets(code,network,address)
 );
 CREATE INDEX nftree_pool_expiry ON public.nftree_pool_reviews(expires_at) WHERE proof IS NULL;
 CREATE TABLE public.nftree_pool_receipts (
   digest text PRIMARY KEY REFERENCES public.nftree_pool_reviews(digest),
   item text NOT NULL UNIQUE CHECK(item ~ '^0x[a-f0-9]{64}$'),
   coin text NOT NULL UNIQUE CHECK(coin ~ '^0x[a-f0-9]{64}$' AND coin<>item),
   sale jsonb NOT NULL,
   payment_digest text UNIQUE CHECK(payment_digest<>digest AND payment_digest ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
   settled_at timestamptz CHECK(isfinite(settled_at)),
   CHECK ((payment_digest IS NULL)=(settled_at IS NULL)),
   CHECK ((sale->>'digest'=digest AND sale->>'item'=item AND sale#>>'{coin,objectId}'=coin
     AND sale->>'serial' ~ '^[0-9]+$' AND sale->>'time' IS NOT NULL) IS TRUE)
 );
 CREATE TABLE public.nftree_sold_originals(item text PRIMARY KEY CHECK(item ~ '^0x[a-f0-9]{64}$'));
 REVOKE ALL ON public.nftree_sold_originals,public.nftree_pool_receipts,public.nftree_pool_reviews FROM PUBLIC;
 INSERT INTO public.nftree_sold_originals SELECT item FROM public.nftree_primary_receipts;

 CREATE FUNCTION public.nftree_claim_original() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog AS $claim$
 BEGIN
   INSERT INTO public.nftree_sold_originals VALUES(NEW.item);
   RETURN NEW;
 END; $claim$;
 CREATE TRIGGER nftree_claim_pool AFTER INSERT ON public.nftree_pool_receipts
   FOR EACH ROW EXECUTE FUNCTION public.nftree_claim_original();
 CREATE TRIGGER nftree_claim_selected AFTER INSERT ON public.nftree_primary_receipts
   FOR EACH ROW EXECUTE FUNCTION public.nftree_claim_original();

 CREATE FUNCTION public.nftree_guard_pool() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog AS $guard$
 BEGIN
   IF TG_OP IN ('DELETE','TRUNCATE') OR TG_TABLE_NAME IN ('nftree_sold_originals','nftree_primary_receipts') THEN
     RAISE EXCEPTION 'Original sale history is immutable';
   END IF;
   IF TG_TABLE_NAME='nftree_pool_reviews' THEN
     IF TG_OP='INSERT' THEN
       IF NEW.proof IS NOT NULL THEN RAISE EXCEPTION 'Review must start unsigned'; END IF;
     ELSIF OLD.proof IS NOT NULL OR NEW.proof IS NULL OR
       (to_jsonb(NEW)-'proof'-'accepted_at') IS DISTINCT FROM (to_jsonb(OLD)-'proof'-'accepted_at') THEN
       RAISE EXCEPTION 'Only initial consent is allowed';
     END IF;
   ELSIF TG_OP='INSERT' THEN
     IF NEW.payment_digest IS NOT NULL OR NOT EXISTS (
       SELECT FROM public.nftree_pool_reviews r WHERE r.digest=NEW.digest AND r.proof IS NOT NULL
       AND r.buyer=NEW.sale->>'buyer' AND r.pool_id=NEW.sale->>'pool'
       AND r.accepted_at<(NEW.sale->>'time')::timestamptz AND (NEW.sale->>'time')::timestamptz<=r.expires_at
     ) THEN RAISE EXCEPTION 'Missing timely consent or invalid receipt'; END IF;
   ELSIF OLD.payment_digest IS NOT NULL OR NEW.payment_digest IS NULL
      OR (NEW.digest,NEW.item,NEW.coin,NEW.sale) IS DISTINCT FROM (OLD.digest,OLD.item,OLD.coin,OLD.sale)
      OR NEW.settled_at<(OLD.sale->>'time')::timestamptz THEN
     RAISE EXCEPTION 'Invalid payment transition';
   END IF;
   RETURN NEW;
 END; $guard$;
 CREATE TRIGGER nftree_review_once BEFORE INSERT OR UPDATE OR DELETE ON public.nftree_pool_reviews
   FOR EACH ROW EXECUTE FUNCTION public.nftree_guard_pool();
 CREATE TRIGGER nftree_payment_once BEFORE INSERT OR UPDATE OR DELETE ON public.nftree_pool_receipts
   FOR EACH ROW EXECUTE FUNCTION public.nftree_guard_pool();
 CREATE TRIGGER nftree_protect_claim BEFORE UPDATE OR DELETE ON public.nftree_sold_originals
   FOR EACH ROW EXECUTE FUNCTION public.nftree_guard_pool();
 CREATE TRIGGER nftree_protect_selected_item BEFORE UPDATE OF item OR DELETE ON public.nftree_primary_receipts
   FOR EACH ROW EXECUTE FUNCTION public.nftree_guard_pool();

 CREATE TRIGGER nftree_pool_reviews_keep BEFORE TRUNCATE ON public.nftree_pool_reviews
   FOR EACH STATEMENT EXECUTE FUNCTION public.nftree_guard_pool();
 CREATE TRIGGER nftree_pool_receipts_keep BEFORE TRUNCATE ON public.nftree_pool_receipts
   FOR EACH STATEMENT EXECUTE FUNCTION public.nftree_guard_pool();
 CREATE TRIGGER nftree_claims_keep BEFORE TRUNCATE ON public.nftree_sold_originals
   FOR EACH STATEMENT EXECUTE FUNCTION public.nftree_guard_pool();

 -- Deferred so confirmPayment can record the payment and commission in one CTE.
 CREATE FUNCTION public.nftree_match_pool_credit() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog AS $credit$
 BEGIN
   IF NOT EXISTS (
     SELECT FROM public.nftree_pool_reviews r
     LEFT JOIN public.nftree_referral_commissions c ON c.network=r.network
       AND c.transaction_id=r.digest AND c.event_index=0
     WHERE r.digest=NEW.digest AND (
       (r.recipient IS NULL AND c.transaction_id IS NULL) OR
       (c.recipient=r.recipient AND c.code=r.code AND c.asset='0x2::sui::SUI'
        AND c.decimals=9 AND c.amount_atomic=1000000000 AND c.settled_at=NEW.settled_at)
     )
   ) THEN RAISE EXCEPTION 'Missing or inconsistent referral payment'; END IF;
   RETURN NULL;
 END; $credit$;
 CREATE CONSTRAINT TRIGGER nftree_pool_credit AFTER UPDATE ON public.nftree_pool_receipts
   DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.nftree_match_pool_credit();

 -- Fail within the same statement while the selected receipt lock is held.
 SELECT * INTO STRICT verification FROM (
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
 'nftree_pool_reviews_keep','nftree_pool_receipts_keep','nftree_claims_keep')) AS enabled_triggers
 ) AS result;
 IF verification.reviews<>0 OR verification.receipts<>0 OR verification.mismatches<>0
    OR verification.claims<>verification.selected_sales OR verification.enabled_triggers<>10
    OR verification.credits<>before_credits OR verification.bindings<>before_bindings THEN
   RAISE EXCEPTION 'Settlement installation verification failed';
 END IF;
END; $install$;
