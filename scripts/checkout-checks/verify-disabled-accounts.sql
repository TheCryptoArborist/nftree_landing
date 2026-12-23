SELECT s AS service,
  CASE WHEN r.oid IS NULL THEN 'ABSENT'
       WHEN r.rolcanlogin THEN 'ENABLED'
       ELSE 'DISABLED' END AS login_status,
  coalesce(r.rolinherit AND NOT (r.rolcanlogin OR r.rolsuper OR r.rolcreatedb
    OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
    AND has_schema_privilege(r.oid,'public','USAGE')
    AND NOT has_schema_privilege(r.oid,'public','CREATE')
    AND has_database_privilege(r.oid,current_database(),'CONNECT')
    AND NOT has_database_privilege(r.oid,current_database(),'CREATE'),false) AS restricted,
  EXISTS (
    SELECT FROM pg_auth_members m
    WHERE m.member=r.oid AND m.roleid=g.oid
      AND m.inherit_option AND NOT m.admin_option AND NOT m.set_option
      AND (SELECT count(*) FROM pg_auth_members WHERE member=r.oid)=1
      AND pg_has_role(r.oid,g.oid,'USAGE')
  ) AS membership_ok
FROM (VALUES ('gateway'),('report'),('worker')) AS services(s)
LEFT JOIN pg_roles g ON g.rolname='nftree_r2_' || s
LEFT JOIN pg_roles r ON r.rolname='nftree_r2_' || s || '_login'
ORDER BY s;
