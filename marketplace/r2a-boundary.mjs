// Private pure check. No network access. Inputs are trusted runtime metadata and
// a reviewed server-side policy, never request headers or a caller-supplied role.
const storefront='4d62f7a3-d5c0-4808-a01e-d00b6e232d88';
const roles=['gateway','worker','report'];
const forbidden=['NETLIFY_DB_URL','NETLIFY_DATABASE_URL','DATABASE_URL',
 'PGPASSWORD','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGPASSFILE','PGHOST','PGUSER',
 'PGDATABASE','PGSSLMODE','NETLIFY_AUTH_TOKEN','NODE_TLS_REJECT_UNAUTHORIZED'];
const permitted=['R2A_HOST','R2A_DATABASE','R2A_LOGIN','R2A_PASSWORD'];
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export function allowedContext(role,context,policy,env,api){
 try{
  if(!roles.includes(role)||!api||typeof api.has!=='function')return false;
  if(forbidden.some(key=>Object.hasOwn(env,key)||api.has(key)))return false;
  if(Object.keys(env).some(k=>k.startsWith('R2A_')&&!permitted.includes(k)))return false;
  const ids=roles.map(k=>policy[k]?.id);
  if(ids.some(id=>!uuid.test(id)||id===storefront)||new Set(ids).size!==3)return false;
  const pin=policy[role];
  if(!pin.host||!pin.database||!pin.url||new URL(pin.url).origin!==pin.url||!pin.url.startsWith('https://'))return false;
  return context.deploy.context==='production'&&context.deploy.published===true&&
   context.site.id===pin.id&&context.site.url===pin.url&&
   env.SITE_ID===pin.id&&env.URL===pin.url&&env.R2A_HOST===pin.host&&
   env.R2A_DATABASE===pin.database&&env.R2A_LOGIN==='nftree_r2_'+role+'_login';
 }catch{return false}
}
