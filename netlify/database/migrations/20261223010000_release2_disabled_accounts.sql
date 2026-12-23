-- NFTree Release 2. One atomic statement. No credentials or service activation.
-- Expected relation and column grants come from marketplace/referral-grants.mjs.
DO $stage$
DECLARE
  svc text;
  grp text;
  acct text;
  gid oid;
  expected text[];
  actual text[];
BEGIN
  SET LOCAL search_path = pg_catalog, pg_temp;
  SET LOCAL lock_timeout = '3s';
  IF current_user <> 'netlifydb_owner'
     OR session_user <> current_user
     OR pg_is_in_recovery() OR current_setting('transaction_read_only') <> 'off'
     OR current_setting('server_version_num')::int < 160000
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND rolcreaterole)
     OR NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('public.nftree_service_limits') AND relrowsecurity)
  THEN RAISE EXCEPTION 'Operator, version or row security check failed';
  END IF;

  SET LOCAL createrole_self_grant = '';
  IF NOT pg_try_advisory_xact_lock(2501, 402) THEN
    RAISE EXCEPTION 'Release 2 installer busy';
  END IF;

  FOR svc, expected IN VALUES
    ('report', ARRAY[
      'nftree_r2_status:SELECT:*'
    ]::text[]),
    ('gateway', ARRAY[
      'nftree_affiliates:SELECT:*',
      'nftree_buyer_bindings:SELECT:*',
      'nftree_distribution_queue:INSERT:checkpoint',
      'nftree_distribution_queue:INSERT:digest',
      'nftree_distribution_queue:SELECT:*',
      'nftree_distribution_queue:UPDATE:digest',
      'nftree_effective_bindings:SELECT:*',
      'nftree_login_challenges:DELETE:*',
      'nftree_login_challenges:INSERT:*',
      'nftree_login_challenges:SELECT:*',
      'nftree_official_quotes:INSERT:*',
      'nftree_official_quotes:SELECT:*',
      'nftree_pool_receipts:SELECT:digest',
      'nftree_pool_receipts:SELECT:payment_digest',
      'nftree_pool_receipts:SELECT:sale',
      'nftree_pool_reviews:INSERT:buyer',
      'nftree_pool_reviews:INSERT:code',
      'nftree_pool_reviews:INSERT:digest',
      'nftree_pool_reviews:INSERT:expires_at',
      'nftree_pool_reviews:INSERT:nonce',
      'nftree_pool_reviews:INSERT:pool_id',
      'nftree_pool_reviews:INSERT:recipient',
      'nftree_pool_reviews:SELECT:*',
      'nftree_pool_reviews:UPDATE:accepted_at',
      'nftree_pool_reviews:UPDATE:proof',
      'nftree_referral_sessions:DELETE:*',
      'nftree_referral_sessions:INSERT:buyer',
      'nftree_referral_sessions:INSERT:expires',
      'nftree_referral_sessions:INSERT:token_hash',
      'nftree_referral_sessions:SELECT:*',
      'nftree_referral_sessions:UPDATE:requests',
      'nftree_referral_wallets:SELECT:*',
      'nftree_service_limits:DELETE:*',
      'nftree_service_limits:INSERT:*',
      'nftree_service_limits:SELECT:*',
      'nftree_service_limits:UPDATE:hits',
      'nftree_treasury_approvals:INSERT:authority',
      'nftree_treasury_approvals:INSERT:digest',
      'nftree_treasury_approvals:INSERT:expires',
      'nftree_treasury_approvals:INSERT:message',
      'nftree_treasury_approvals:INSERT:nonce',
      'nftree_treasury_approvals:SELECT:*',
      'nftree_treasury_approvals:UPDATE:approved_at',
      'nftree_treasury_approvals:UPDATE:expires',
      'nftree_treasury_approvals:UPDATE:message',
      'nftree_treasury_approvals:UPDATE:nonce',
      'nftree_treasury_approvals:UPDATE:proof'
    ]::text[]),
    ('worker', ARRAY[
      'nftree_distribution_queue:SELECT:*',
      'nftree_distribution_queue:UPDATE:prepared_at',
      'nftree_distribution_queue:UPDATE:proposed_payment',
      'nftree_official_quotes:SELECT:*',
      'nftree_pool_receipts:INSERT:coin',
      'nftree_pool_receipts:INSERT:digest',
      'nftree_pool_receipts:INSERT:item',
      'nftree_pool_receipts:INSERT:sale',
      'nftree_pool_receipts:SELECT:*',
      'nftree_pool_receipts:UPDATE:payment_digest',
      'nftree_pool_receipts:UPDATE:settled_at',
      'nftree_pool_reviews:SELECT:*',
      'nftree_referral_commissions:INSERT:*',
      'nftree_referral_commissions:SELECT:*',
      'nftree_sold_originals:INSERT:*',
      'nftree_sold_originals:SELECT:*',
      'nftree_treasury_approvals:SELECT:*',
      'nftree_verified_sales:INSERT:*',
      'nftree_verified_sales:SELECT:*'
    ]::text[])
  LOOP
    grp := 'nftree_r2_' || svc;
    acct := grp || '_login';
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=acct)
    THEN RAISE EXCEPTION 'Account already exists: %', acct;
    END IF;

    SELECT g.oid INTO gid FROM pg_roles g
    WHERE g.rolname=grp AND NOT (g.rolcanlogin OR g.rolinherit
      OR g.rolsuper OR g.rolcreatedb OR g.rolcreaterole
      OR g.rolreplication OR g.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=g.oid)
      AND EXISTS (SELECT FROM pg_auth_members WHERE roleid=g.oid
        AND member=current_user::regrole AND admin_option);
    IF gid IS NULL THEN RAISE EXCEPTION 'Group check failed: %', grp;
    END IF;

    WITH rights AS (
      SELECT c.relname AS rel, '*' AS col, c.relacl AS acl
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace
      UNION ALL
      SELECT c.relname, a.attname::text, a.attacl
      FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE c.relnamespace='public'::regnamespace
    ), entries AS (
      SELECT rel, p.grantee, p.is_grantable,
        rel || ':' || p.privilege_type || ':' || col AS permission
      FROM rights CROSS JOIN LATERAL aclexplode(acl) p
    )
    SELECT array_agg(permission ORDER BY permission COLLATE "C")
      FILTER (WHERE grantee=gid) INTO actual
    FROM entries
    HAVING NOT bool_or((grantee=gid AND is_grantable)
      OR (grantee=0 AND left(rel,7)='nftree_'));
    IF actual IS DISTINCT FROM expected OR EXISTS (
      SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relowner=gid
    ) THEN RAISE EXCEPTION 'Grant check failed: %', grp;
    END IF;

    -- PostgreSQL creates ordinary roles without administrative flags by default.
    EXECUTE format('CREATE ROLE %I NOLOGIN INHERIT PASSWORD NULL', acct);
    EXECUTE format('GRANT %I TO %I WITH ADMIN FALSE, INHERIT TRUE, SET FALSE', grp, acct);

    IF NOT EXISTS (
      SELECT FROM pg_roles r JOIN pg_auth_members m ON m.member=r.oid
      WHERE r.rolname=acct AND r.rolinherit AND NOT (r.rolcanlogin
        OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
        OR r.rolreplication OR r.rolbypassrls)
        AND m.roleid=gid AND m.inherit_option AND NOT m.admin_option AND NOT m.set_option
        AND (SELECT count(*) FROM pg_auth_members WHERE member=r.oid)=1
        AND pg_has_role(r.oid,gid,'USAGE')
        AND has_schema_privilege(r.oid,'public','USAGE')
        AND NOT has_schema_privilege(r.oid,'public','CREATE')
        AND has_database_privilege(r.oid,current_database(),'CONNECT')
        AND NOT has_database_privilege(r.oid,current_database(),'CREATE')
    ) THEN RAISE EXCEPTION 'Account check failed: %', acct;
    END IF;
  END LOOP;
END
$stage$;
