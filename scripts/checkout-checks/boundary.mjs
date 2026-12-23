import assert from 'node:assert/strict';
import {allowedContext} from '../../marketplace/r2a-boundary.mjs';
import {productionPool} from '../../marketplace/r2a-connections.mjs';
const roles=['gateway','worker','report'];
const policy=Object.fromEntries(roles.map((role,i)=>[role,{
 id:'00000000-0000-0000-0000-00000000000'+i,url:'https://'+role+'.invalid',host:'fixture.invalid',database:'fixture'}]));
for(const role of roles){
 const site=policy[role],ctx={site,deploy:{context:'production',published:true}};
 const env={SITE_ID:site.id,URL:site.url,R2A_LOGIN:'nftree_r2_'+role+'_login',R2A_HOST:site.host,R2A_DATABASE:site.database};
 const api={has:()=>false};
 assert(allowedContext(role,ctx,policy,env,api));
 assert.throws(()=>productionPool(role,ctx));
 for(const key of ['NETLIFY_DB_URL','NETLIFY_DATABASE_URL','DATABASE_URL','PGPASSWORD','PGOPTIONS','NETLIFY_AUTH_TOKEN']){
  assert(!allowedContext(role,ctx,policy,{...env,[key]:''},api));
  assert(!allowedContext(role,ctx,policy,env,{has:k=>k===key}));
 }
 for(const delta of [{R2A_HOST:'wrong.invalid'},{R2A_DATABASE:'other'},{R2A_LOGIN:'owner'},{R2A_OTHER_PASSWORD:'x'}])
  assert(!allowedContext(role,ctx,policy,{...env,...delta},api));
 for(const delta of [{published:false},{context:'deploy-preview'},{context:'branch-deploy'}])
  assert(!allowedContext(role,{site,deploy:{...ctx.deploy,...delta}},policy,env,api));
 assert(!allowedContext(role,ctx,{...policy,report:policy.gateway},env,api));
 const storefront={...site,id:'4d62f7a3-d5c0-4808-a01e-d00b6e232d88'};
 assert(!allowedContext(role,{...ctx,site:storefront},{...policy,[role]:storefront},{...env,SITE_ID:storefront.id},api));
}
console.error('Three synthetic service contexts checked. Shared credentials, mixed projects, storefront, previews and unpublished deployments refused.');
