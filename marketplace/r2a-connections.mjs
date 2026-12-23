// Server only. Supply one isolated secret per process, never the site owner DSN.
import pg from 'pg';
import {expectedGrants,exactGrants} from './referral-grants.mjs';
const roles=['gateway','worker','report'];
const guard=ok=>{if(!ok)throw Error('Restricted database connection required')};
const audit=`SELECT current_user=session_user AND current_user=$1
 AND ${exactGrants}
 AND has_schema_privilege(current_user,'public','USAGE')
 AND ($4<>'gateway' OR row_security_active('public.nftree_service_limits'::regclass))
 AND current_database()=$2 AND r.rolcanlogin AND r.rolinherit
 AND NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls OR r.rolreplication)
 AND NOT has_schema_privilege(current_user,'public','CREATE')
 AND NOT has_database_privilege(current_database(),'CREATE')
 AND pg_has_role(current_user,$3::name,'USAGE')
 AND (SELECT count(*) FROM pg_auth_members WHERE member=r.oid)=1
 AND EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid
  AND m.roleid=$3::regrole AND m.inherit_option AND NOT m.set_option AND NOT m.admin_option)
 AND NOT EXISTS (SELECT FROM pg_auth_members m WHERE m.member=$3::regrole)
 AND NOT EXISTS (SELECT FROM pg_roles g WHERE g.rolname=$3 AND
   (g.rolinherit OR g.rolcanlogin OR g.rolsuper OR g.rolcreaterole OR g.rolcreatedb OR g.rolbypassrls OR g.rolreplication))
 AND NOT EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace
   AND c.relkind IN ('r','p','v','m','f') AND (c.relowner=r.oid OR EXISTS
   (SELECT FROM aclexplode(c.relacl) a WHERE a.grantee=r.oid)
   OR EXISTS (SELECT FROM pg_attribute col CROSS JOIN LATERAL aclexplode(col.attacl) a
    WHERE col.attrelid=c.oid AND a.grantee=r.oid)))
 AND NOT EXISTS (SELECT FROM pg_class c
  WHERE c.relnamespace='public'::regnamespace AND left(c.relname,7)='nftree_'
   AND c.relkind IN ('r','p','v','m','f')
   AND (c.relowner=$3::regrole OR EXISTS (SELECT FROM aclexplode(c.relacl) a
      WHERE a.grantee=0 OR (a.grantee=$3::regrole AND a.is_grantable))
    OR EXISTS (SELECT FROM pg_attribute col CROSS JOIN LATERAL aclexplode(col.attacl) a
      WHERE col.attrelid=c.oid AND (a.grantee=0 OR (a.grantee=$3::regrole AND a.is_grantable)))
    OR has_table_privilege(current_user,c.oid,'TRUNCATE,TRIGGER,REFERENCES')
    OR ($4='report' AND (has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE')
        OR has_table_privilege(current_user,c.oid,'DELETE')
        OR (c.relname<>'nftree_r2_status' AND has_any_column_privilege(current_user,c.oid,'SELECT'))))))
 AND has_table_privilege(current_user,'public.nftree_r2_status','SELECT')=($4='report')
 AND has_any_column_privilege(current_user,'public.nftree_referral_sessions','SELECT')=($4='gateway')
 AND has_any_column_privilege(current_user,'public.nftree_verified_sales','INSERT')=($4='worker')
 AND has_any_column_privilege(current_user,'public.nftree_referral_commissions','INSERT')=($4='worker')
 AND has_column_privilege(current_user,'public.nftree_treasury_approvals','proof','UPDATE')=($4='gateway')
 AND NOT has_table_privilege(current_user,'public.nftree_verified_sales','DELETE,TRUNCATE')
 AS ok FROM pg_roles r WHERE r.rolname=current_user`;
// Returns booleans only. A failed or partial check never releases a usable client.
export async function verifyAccess(pool){
 const c=await pool.connect();
 try{
  await c.query('BEGIN READ ONLY');
  const {rows}=await c.query("SELECT current_setting('transaction_read_only')='on' AS protected, current_user=session_user AS direct");
  guard(rows.length===1&&rows[0].protected&&rows[0].direct);
  return true;
 }finally{
  try{await c.query('ROLLBACK')}finally{c.release(true)}
 }
}
export function checkedPool(raw,role,user,database){
 guard(roles.includes(role));
 async function connect(){
  const c=await raw.connect();
  try{
   const {rows}=await c.query(audit,[user,database,'nftree_r2_'+role,role,expectedGrants(role)]);
   guard(rows.length===1&&rows[0].ok===true);
   return c;
  }catch{c.release(true); throw Error('Database access held')}
 }
 return Object.freeze({connect,end:()=>raw.end(),async query(...args){
  const c=await connect();
  try{return await c.query(...args)}finally{c.release()}
 }});
}
import {allowedContext} from './r2a-boundary.mjs';
// Deliberately empty until independently isolated service projects are approved.
const approved=Object.freeze({});
export function productionPool(role,context){
 const env=process.env;
 guard(allowedContext(role,context,approved,env,globalThis.Netlify?.env));
 const {R2A_HOST:host,R2A_DATABASE:database,R2A_PASSWORD:password,R2A_LOGIN:user}=env;
 guard(user==='nftree_r2_'+role+'_login'&&typeof password==='string'&&password.length>=24&&
  typeof host==='string'&&/^[a-z0-9.-]+[.][a-z]{2,}$/.test(host)&&
  typeof database==='string'&&/^[a-zA-Z0-9_-]+$/.test(database));
 const raw=new pg.Pool({user,password,host,database,port:5432,ssl:{rejectUnauthorized:true},
  max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:10000,statement_timeout:8000,
  idle_in_transaction_session_timeout:15000,options:'-c search_path=pg_catalog,public,pg_temp'});
 raw.on('error',()=>console.error('Restricted pool connection closed'));
 return checkedPool(raw,role,user,database);
}
