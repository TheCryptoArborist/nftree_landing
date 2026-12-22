-- Release 2 schema and permission checks only. No login or service activation.
DO $nftree_install$
DECLARE issue text;
BEGIN
 PERFORM set_config('search_path','pg_catalog,public,pg_temp',true);
 PERFORM set_config('lock_timeout','3s',true);
 IF NOT pg_try_advisory_xact_lock(2501, 402) THEN RAISE EXCEPTION 'Installer busy'; END IF;
 LOCK TABLE public.nftree_pool_reviews,public.nftree_pool_receipts,public.nftree_sold_originals
 IN SHARE ROW EXCLUSIVE MODE NOWAIT;
SELECT result INTO STRICT issue FROM (
WITH assessment AS (
-- Aggregate readiness only. Run before either proposed migration. No balance or wallet output.
SELECT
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
 NOT EXISTS (SELECT FROM public.nftree_effective_bindings GROUP BY network,buyer HAVING count(*)>1) AS unique_bindings
)
SELECT coalesce(string_agg(key, ', ' ORDER BY key),'PASS') AS result
FROM assessment a CROSS JOIN LATERAL jsonb_each_text(to_jsonb(a))
WHERE value IS DISTINCT FROM 'true'
) validation;
IF issue <> 'PASS' THEN RAISE EXCEPTION 'Release 2 preflight held: %',issue; END IF;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
-- Preparation only. Requires the existing NFTree pool ledger.

CREATE TABLE public.nftree_login_challenges (
 ticket text PRIMARY KEY, buyer text NOT NULL, nonce text UNIQUE NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX nftree_login_expiry ON public.nftree_login_challenges(expires);
CREATE TABLE public.nftree_service_limits(bucket text PRIMARY KEY,hits int NOT NULL,expires timestamptz NOT NULL);
REVOKE ALL ON public.nftree_login_challenges,public.nftree_service_limits FROM PUBLIC;
CREATE TABLE public.nftree_referral_sessions (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 buyer text NOT NULL CHECK(buyer ~ '^0x[a-f0-9]{64}$'),
 expires timestamptz NOT NULL,
 requests integer NOT NULL DEFAULT 0 CHECK(requests BETWEEN 0 AND 20)
);
CREATE INDEX nftree_session_expiry ON public.nftree_referral_sessions(expires);
CREATE TABLE public.nftree_distribution_queue (
 digest text PRIMARY KEY REFERENCES public.nftree_pool_reviews(digest),
 checkpoint bigint NOT NULL CHECK(checkpoint>0),
 prepared_at timestamptz,
 proposed_payment text UNIQUE CHECK(proposed_payment ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$' AND proposed_payment<>digest),
 CHECK(proposed_payment IS NULL OR prepared_at IS NOT NULL)
);
REVOKE ALL ON public.nftree_referral_sessions,public.nftree_distribution_queue FROM PUBLIC;
CREATE TABLE public.nftree_treasury_approvals (
 digest text PRIMARY KEY REFERENCES public.nftree_distribution_queue(digest),
 nonce text UNIQUE NOT NULL, authority text NOT NULL, message text NOT NULL, expires timestamptz NOT NULL,
 proof text, approved_at timestamptz,
 CHECK ((proof IS NULL)=(approved_at IS NULL)), CHECK(approved_at<expires)
);
REVOKE ALL ON public.nftree_treasury_approvals FROM PUBLIC;
CREATE FUNCTION public.nftree_queue_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.digest=OLD.digest AND NEW.checkpoint=OLD.checkpoint AND
 ((OLD.prepared_at IS NULL AND NEW.prepared_at IS NOT NULL AND NEW.proposed_payment IS NULL)
 OR (NEW.prepared_at=OLD.prepared_at AND OLD.proposed_payment IS NULL AND NEW.proposed_payment IS NOT NULL
 AND EXISTS(SELECT FROM public.nftree_treasury_approvals a WHERE a.digest=NEW.digest AND a.proof IS NOT NULL AND a.expires>clock_timestamp())))
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Settlement already reserved';
END $$;
CREATE TRIGGER nftree_queue_once BEFORE UPDATE OR DELETE ON public.nftree_distribution_queue
 FOR EACH ROW EXECUTE FUNCTION public.nftree_queue_guard();

-- Review only. Apply after the existing pool ledger and referral-queue.sql.

CREATE TABLE public.nftree_official_quotes (
  reference text PRIMARY KEY CHECK(reference ~ '^[0-9a-f]{64}$'),
  kind_hash text UNIQUE NOT NULL CHECK(kind_hash ~ '^[0-9a-f]{64}$'),
  terms jsonb NOT NULL,
  package_id text NOT NULL,
  checkpoint bigint NOT NULL CHECK(checkpoint>0)
);
CREATE TABLE public.nftree_verified_sales (
  digest text PRIMARY KEY CHECK(digest ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  channel text NOT NULL CHECK(channel IN ('official','original-pool')),
  quote text UNIQUE REFERENCES public.nftree_official_quotes(reference),
  listing text UNIQUE,
  buyer text NOT NULL CHECK(buyer ~ '^0x[0-9a-f]{64}$'),
  recipient text CHECK(recipient IS NULL OR (recipient ~ '^0x[0-9a-f]{64}$' AND recipient<>buyer)),
  gross_mist bigint NOT NULL CHECK(gross_mist=25000000000),
  referral_mist bigint NOT NULL CHECK(referral_mist=CASE WHEN recipient IS NULL THEN 0 ELSE gross_mist*4/100 END),
  payment text UNIQUE NOT NULL CHECK(payment ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  settled_at timestamptz NOT NULL,
  CHECK((channel='official' AND quote IS NOT NULL AND listing IS NOT NULL AND payment=digest)
     OR (channel='original-pool' AND quote IS NULL AND listing IS NULL AND payment<>digest))
);
REVOKE ALL ON public.nftree_official_quotes,public.nftree_verified_sales FROM PUBLIC;
-- Official sales must contend with both legacy channels for the same original.
CREATE FUNCTION public.nftree_release2_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE t jsonb;
BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Immutable settlement evidence'; END IF;
 IF NEW.channel='official' THEN
  SELECT terms INTO STRICT t FROM public.nftree_official_quotes WHERE reference=NEW.quote;
  IF t->>'listing' IS DISTINCT FROM NEW.listing OR t->>'buyer' IS DISTINCT FROM NEW.buyer
   OR t->>'recipient' IS DISTINCT FROM NEW.recipient OR t->>'price' IS DISTINCT FROM NEW.gross_mist::text
   THEN RAISE EXCEPTION 'Quote mismatch'; END IF;
  INSERT INTO public.nftree_sold_originals(item) VALUES(t->>'original');
 ELSE
  IF NOT EXISTS(SELECT FROM public.nftree_pool_receipts p JOIN public.nftree_pool_reviews r USING(digest)
   WHERE p.digest=NEW.digest AND p.payment_digest=NEW.payment AND p.settled_at=NEW.settled_at
    AND r.buyer=NEW.buyer AND r.recipient IS NOT DISTINCT FROM NEW.recipient AND r.proof IS NOT NULL)
   THEN RAISE EXCEPTION 'Unverified settlement'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER nftree_verified_claim AFTER INSERT ON public.nftree_verified_sales
 FOR EACH ROW EXECUTE FUNCTION public.nftree_release2_guard();
CREATE TRIGGER nftree_verified_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.nftree_verified_sales
 FOR EACH STATEMENT EXECUTE FUNCTION public.nftree_release2_guard();
CREATE TRIGGER nftree_quote_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.nftree_official_quotes
 FOR EACH STATEMENT EXECUTE FUNCTION public.nftree_release2_guard();

CREATE VIEW public.nftree_r2_status WITH (security_barrier=true) AS
-- Private, read-only view of Release 2. No signatures, nonces or draft bytes.
-- Include unresolved receipts even when no payment has been proposed.
WITH inputs AS (
 SELECT q.digest,'original-pool'::text AS channel,r.recipient,r.buyer,
   r.proof IS NOT NULL AS consent,r.expires_at AS consent_until,q.prepared_at,
   a.approved_at,a.expires AS approval_until,q.proposed_payment,p.payment_digest
 FROM public.nftree_distribution_queue q
 JOIN public.nftree_pool_reviews r USING(digest)
 LEFT JOIN public.nftree_treasury_approvals a USING(digest)
 LEFT JOIN public.nftree_pool_receipts p USING(digest)
 UNION ALL
 SELECT v.digest,v.channel,v.recipient,v.buyer,true,NULL,NULL,NULL,NULL,v.digest,v.digest
 FROM public.nftree_verified_sales v WHERE v.channel='official'
), checks AS (
 SELECT i.*,v.referral_mist,v.settled_at,v.digest IS NOT NULL AS recorded,
   v.channel=i.channel AND v.buyer=i.buyer AND v.recipient IS NOT DISTINCT FROM i.recipient
     AND v.payment=i.payment_digest AND v.payment=i.proposed_payment AS matching,
   c.entries,c.verified_mist
 FROM inputs i LEFT JOIN public.nftree_verified_sales v USING(digest)
 CROSS JOIN LATERAL (
   SELECT count(*) AS entries,COALESCE(sum(amount_atomic) FILTER (
     WHERE recipient=i.recipient AND event_index=0 AND asset='0x2::sui::SUI' AND decimals=9
       AND settled_at=v.settled_at),0) AS verified_mist
   FROM public.nftree_referral_commissions
   WHERE network='sui:mainnet' AND transaction_id=i.digest
 ) c
)
SELECT digest,channel,proposed_payment,settled_at,referral_mist,verified_mist,
 CASE
  WHEN recorded AND matching IS TRUE AND verified_mist=referral_mist
    AND entries=CASE WHEN recipient IS NULL THEN 0 ELSE 1 END THEN 'settled'
  WHEN recorded OR entries>0 OR payment_digest IS NOT NULL THEN 'ledger-mismatch'
  WHEN proposed_payment IS NOT NULL THEN 'payment-unconfirmed'
  WHEN approved_at IS NOT NULL AND approval_until<=clock_timestamp() THEN 'expired-handoff'
  WHEN approved_at IS NOT NULL THEN 'reviewed-no-payment'
  WHEN prepared_at IS NOT NULL THEN 'awaiting-treasury-review'
  WHEN consent THEN 'awaiting-delivery-check'
  WHEN consent_until<=clock_timestamp() THEN 'consent-expired'
  ELSE 'awaiting-consent'
 END AS state
FROM checks ORDER BY digest;

-- Private candidate only. Run after queue and ledger in the same change.
-- No passwords, membership assignment, login or public endpoints.

-- Only the eight relations and two trigger functions just created in this transaction.
-- Remove non-owner defaults before granting service access. Never change global defaults.
DECLARE
 entry record;
BEGIN
 FOR entry IN
  SELECT DISTINCT c.relname, r.rolname
  FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
  JOIN pg_roles r ON r.oid=a.grantee
  WHERE c.relnamespace='public'::regnamespace
    AND c.relname IN ('nftree_login_challenges','nftree_service_limits','nftree_referral_sessions',
     'nftree_distribution_queue','nftree_treasury_approvals','nftree_verified_sales','nftree_official_quotes','nftree_r2_status')
    AND c.relowner=current_user::regrole AND a.grantor=c.relowner AND a.grantee<>c.relowner
 LOOP
  EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM %I RESTRICT',entry.relname,entry.rolname);
 END LOOP;
 FOR entry IN
  SELECT DISTINCT p.proname,r.rolname
  FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
  JOIN pg_roles r ON r.oid=a.grantee
  WHERE p.oid IN ('public.nftree_queue_guard()'::regprocedure,'public.nftree_release2_guard()'::regprocedure)
    AND p.proowner=current_user::regrole AND a.grantor=p.proowner AND a.grantee<>p.proowner
 LOOP
  EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I() FROM %I RESTRICT',entry.proname,entry.rolname);
 END LOOP;
END;
CREATE ROLE nftree_r2_gateway NOLOGIN NOINHERIT;
CREATE ROLE nftree_r2_worker NOLOGIN NOINHERIT;
CREATE ROLE nftree_r2_report NOLOGIN NOINHERIT;
SET LOCAL search_path = pg_catalog, public, pg_temp;
GRANT USAGE ON SCHEMA public TO nftree_r2_gateway,nftree_r2_worker,nftree_r2_report;
GRANT SELECT ON nftree_effective_bindings,nftree_referral_wallets,nftree_affiliates,nftree_buyer_bindings TO nftree_r2_gateway;
GRANT SELECT(digest,sale,payment_digest) ON nftree_pool_receipts TO nftree_r2_gateway;
GRANT SELECT,INSERT,DELETE ON nftree_login_challenges TO nftree_r2_gateway;
GRANT SELECT,INSERT(token_hash,buyer,expires),DELETE ON nftree_referral_sessions TO nftree_r2_gateway;
GRANT UPDATE(requests) ON nftree_referral_sessions TO nftree_r2_gateway;
-- Cleanup must never remove a live rate limit.
ALTER TABLE public.nftree_service_limits ENABLE ROW LEVEL SECURITY;
CREATE POLICY r2_limits_read ON public.nftree_service_limits FOR SELECT TO nftree_r2_gateway USING (true);
CREATE POLICY r2_limits_add ON public.nftree_service_limits FOR INSERT TO nftree_r2_gateway WITH CHECK (hits=1);
CREATE POLICY r2_limits_hit ON public.nftree_service_limits FOR UPDATE TO nftree_r2_gateway
 USING (true) WITH CHECK (hits BETWEEN 1 AND 40);
CREATE POLICY r2_limits_expire ON public.nftree_service_limits FOR DELETE TO nftree_r2_gateway
 USING (expires<=statement_timestamp());
GRANT SELECT,INSERT,DELETE,UPDATE(hits) ON nftree_service_limits TO nftree_r2_gateway;
GRANT SELECT,INSERT ON nftree_official_quotes TO nftree_r2_gateway;
GRANT SELECT,INSERT(digest,nonce,buyer,pool_id,code,recipient,expires_at),UPDATE(proof,accepted_at) ON nftree_pool_reviews TO nftree_r2_gateway;
-- UPDATE(digest) permits FOR UPDATE. The queue trigger rejects key changes.
GRANT SELECT,INSERT(digest,checkpoint),UPDATE(digest) ON nftree_distribution_queue TO nftree_r2_gateway;
GRANT SELECT,INSERT(digest,authority,nonce,message,expires),UPDATE(nonce,message,expires,proof,approved_at)
 ON nftree_treasury_approvals TO nftree_r2_gateway;
GRANT SELECT ON nftree_pool_reviews,nftree_official_quotes,nftree_treasury_approvals TO nftree_r2_worker;
GRANT SELECT,UPDATE(prepared_at,proposed_payment) ON nftree_distribution_queue TO nftree_r2_worker;
GRANT SELECT,INSERT(digest,item,coin,sale),UPDATE(payment_digest,settled_at) ON nftree_pool_receipts TO nftree_r2_worker;
GRANT SELECT,INSERT ON nftree_verified_sales,nftree_sold_originals,nftree_referral_commissions TO nftree_r2_worker;
-- The installer creates the reporting view from release2-report.sql before this step.
REVOKE EXECUTE ON FUNCTION public.nftree_queue_guard(),public.nftree_release2_guard() FROM PUBLIC;
REVOKE ALL ON public.nftree_r2_status FROM PUBLIC;
GRANT SELECT ON public.nftree_r2_status TO nftree_r2_report;

SELECT result INTO STRICT issue FROM (
WITH assessment AS (
-- Verify the install before committing. No customer data in the result.
WITH roles AS (
 SELECT rolname FROM pg_roles WHERE rolname IN ('nftree_r2_gateway','nftree_r2_worker','nftree_r2_report')
  AND NOT (rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolcanlogin OR rolbypassrls OR rolreplication)
), protected AS (
 SELECT c.* FROM pg_class c WHERE c.relnamespace='public'::regnamespace
 AND c.relname IN ('nftree_login_challenges','nftree_service_limits','nftree_referral_sessions',
 'nftree_distribution_queue','nftree_treasury_approvals','nftree_verified_sales','nftree_official_quotes','nftree_r2_status')
), checks AS (
 SELECT
  NOT EXISTS (
   SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.oid IN ('public.nftree_queue_guard()'::regprocedure,'public.nftree_release2_guard()'::regprocedure)
    AND a.grantee<>p.proowner
  ) AS isolated_functions,
  NOT EXISTS (
   SELECT FROM protected p JOIN pg_attribute col ON col.attrelid=p.oid
   CROSS JOIN LATERAL aclexplode(col.attacl) a
   WHERE a.grantee<>p.relowner AND (a.is_grantable OR a.grantee NOT IN
    (SELECT rolname::regrole::oid FROM roles))
  ) AS isolated_columns,
  (SELECT count(*)=8 FROM protected) AND NOT EXISTS (
    SELECT FROM protected p CROSS JOIN LATERAL aclexplode(p.relacl) a
    WHERE a.grantee<>p.relowner AND (a.is_grantable OR a.grantee NOT IN
     (SELECT rolname::regrole::oid FROM roles))
  ) AS isolated_objects,
  NOT EXISTS (SELECT FROM pg_auth_members m JOIN roles r ON m.member=r.rolname::regrole::oid)
    AS no_parent_roles,
  NOT EXISTS (SELECT FROM roles r JOIN pg_class c ON c.relnamespace='public'::regnamespace
    AND c.relkind IN ('r','v','p','m','f') AND left(c.relname,7)='nftree_'
    WHERE has_table_privilege(r.rolname,c.oid,'TRUNCATE,TRIGGER,REFERENCES')
       OR (r.rolname='nftree_r2_report' AND (
        has_any_column_privilege(r.rolname,c.oid,'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(r.rolname,c.oid,'DELETE')
        OR (c.relname<>'nftree_r2_status' AND has_any_column_privilege(r.rolname,c.oid,'SELECT'))))
  ) AS restricted_access,
  (SELECT relrowsecurity FROM protected WHERE relname='nftree_service_limits')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_service_limits','expires','UPDATE')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_pool_reviews','proof','INSERT')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_pool_reviews','accepted_at','INSERT')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_referral_sessions','requests','INSERT')
   AS constrained_inputs,
  (SELECT count(*)=3 FROM roles) AS restricted_roles,
  NOT EXISTS(SELECT FROM roles WHERE has_schema_privilege(rolname,'public','CREATE')) AS no_schema_writes,
  has_table_privilege('nftree_r2_report','public.nftree_r2_status','SELECT')
   AND NOT has_any_column_privilege('nftree_r2_report','public.nftree_pool_reviews','SELECT')
   AND NOT has_any_column_privilege('nftree_r2_report','public.nftree_referral_sessions','SELECT') AS report_scope,
  has_column_privilege('nftree_r2_gateway','public.nftree_referral_sessions','requests','UPDATE')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_referral_sessions','expires','UPDATE')
   AND NOT has_column_privilege('nftree_r2_gateway','public.nftree_distribution_queue','proposed_payment','UPDATE')
   AND NOT has_any_column_privilege('nftree_r2_gateway','public.nftree_referral_commissions','INSERT') AS gateway_scope,
  has_column_privilege('nftree_r2_worker','public.nftree_distribution_queue','proposed_payment','UPDATE')
   AND has_table_privilege('nftree_r2_worker','public.nftree_referral_commissions','INSERT')
   AND NOT has_any_column_privilege('nftree_r2_worker','public.nftree_treasury_approvals','UPDATE')
   AND NOT has_any_column_privilege('nftree_r2_worker','public.nftree_login_challenges','SELECT') AS worker_scope,
  NOT EXISTS(SELECT FROM roles CROSS JOIN (VALUES ('nftree_verified_sales'),('nftree_official_quotes')) t(tbl)
   WHERE has_table_privilege(rolname,'public.'||tbl,'DELETE,TRUNCATE')
    OR has_any_column_privilege(rolname,'public.'||tbl,'UPDATE')) AS immutable_records,
  NOT EXISTS(SELECT FROM public.nftree_r2_status) AS empty_ledger
)
SELECT * FROM checks
)
SELECT coalesce(string_agg(key, ', ' ORDER BY key),'PASS') AS result
FROM assessment a CROSS JOIN LATERAL jsonb_each_text(to_jsonb(a))
WHERE value IS DISTINCT FROM 'true'
) validation;
IF issue <> 'PASS' THEN RAISE EXCEPTION 'Release 2 postflight held: %',issue; END IF;
END $nftree_install$;
