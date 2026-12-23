// Generate a single catalog-only SQL statement. No database connection.
import {expectedGrants,exactGrants} from '../../marketplace/referral-grants.mjs';
export const summarySQL=['gateway','worker','report'].map(role=>{
 const group='nftree_r2_'+role;
 const grants=expectedGrants(role).map(value=>"'"+value+"'").join(',');
 const check=exactGrants.replaceAll('$3::text::regrole','g.oid').replace('$5::text[]','ARRAY['+grants+']::text[]');
 return `SELECT '${role}' AS service,
  g.oid IS NOT NULL AND NOT (g.rolcanlogin OR g.rolinherit OR g.rolsuper OR
   g.rolcreaterole OR g.rolcreatedb OR g.rolbypassrls OR g.rolreplication)
   AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=g.oid) AS group_restricted,
  (${check}) AS exact_public_grants,
  l.oid IS NOT NULL AS login_present,
  l.oid IS NOT NULL AND l.rolcanlogin AS login_enabled,
  l.oid IS NOT NULL AND l.rolinherit AND NOT (l.rolsuper OR l.rolcreaterole OR
   l.rolcreatedb OR l.rolbypassrls OR l.rolreplication)
   AND (SELECT count(*) FROM pg_catalog.pg_auth_members WHERE member=l.oid)=1
   AND EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=l.oid AND roleid=g.oid)
   AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member=l.oid AND (roleid<>g.oid OR admin_option OR set_option OR NOT inherit_option))
   AS login_membership,
  (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid=to_regclass('public.nftree_service_limits')) AS rate_limit_rls
 FROM (VALUES(1)) AS seed(n)
 LEFT JOIN pg_catalog.pg_roles g ON g.rolname='${group}'
 LEFT JOIN pg_catalog.pg_roles l ON l.rolname='${group}_login'`;
}).join('\nUNION ALL\n')+';\n';
