// One-time production build check. No function, endpoint, wallet list or schedule.
import {execFileSync} from 'node:child_process';
import {getDatabase} from '@netlify/database';
import {SuiGrpcClient} from '@mysten/sui/grpc';
import {binding,trackingReady} from '../../marketplace/pool-service.mjs';
import {trackPoolSales} from '../../public/marketplace/pool-capture.js';
import {pilotPlan} from '../../public/marketplace/pool-pilot.js';
import {destinations} from '../../public/marketplace/allocation.js';
import {projectAdmin} from '../../public/marketplace/payout-proof.js';

const env=process.env;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const query=`
WITH excluded AS (
 SELECT unnest($1::text[]) AS address
 UNION SELECT root_wallet FROM public.nftree_buyer_bindings WHERE buyer=ANY($1::text[])
)
SELECT b.buyer,b.recipient
FROM public.nftree_buyer_bindings b
LEFT JOIN public.nftree_buyer_bindings r ON r.network=b.network AND r.buyer=b.recipient
WHERE b.network='sui:mainnet'
 AND b.recipient<>$2 AND b.root_wallet<>coalesce(r.root_wallet,b.recipient)
 AND NOT EXISTS (SELECT 1 FROM excluded e WHERE e.address IN
   (b.buyer,b.root_wallet,b.recipient,r.root_wallet))
 AND NOT EXISTS (SELECT 1 FROM public.nftree_pool_reviews p
   WHERE p.network=b.network AND p.buyer=b.buyer AND p.proof IS NOT NULL)
ORDER BY b.confirmed_at,b.buyer LIMIT 101`;

async function scan(){
 if(env.NETLIFY!=='true'||env.CONTEXT!=='production'||env.BRANCH!=='main'||
    env.URL?.replace(/\/$/,'')!=='https://nftree.net'||env.SITE_ID!=='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'||
    git('log','-1','--format=%s')!=='Check NFTree pilot availability read only'||
    git('rev-parse','HEAD')!==env.COMMIT_REF||
    git('rev-parse','HEAD:netlify/database/migrations')!=='c8136e2f2caa7bef3386c158e141d52ac909505c'||
    trackingReady()||pilotPlan()!==null||trackPoolSales)throw Error();
 const excluded=[destinations[2],projectAdmin];
 if(!excluded[0].endsWith('35d6')||!excluded[1].endsWith('45c4'))throw Error();
 const client=new SuiGrpcClient({network:'mainnet',baseUrl:env.SUI_GRPC_URL||'https://fullnode.mainnet.sui.io:443'});
 const {pool}=getDatabase();
 let db;
 try{
  db=await pool.connect();
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout='5s'");
  await db.query("SET LOCAL lock_timeout='1s'");
  await db.query('SET LOCAL search_path=pg_catalog,public');
  await db.query('SET LOCAL row_security=off');
  if((await db.query('SHOW transaction_read_only')).rows[0].transaction_read_only!=='on')throw Error();
  const {rows}=await db.query(query,[excluded,destinations[1]]);
  let uncertain=rows.length>100;
  for(const row of rows.slice(0,100)){
   try{
    const match=await binding(db,client,row.buyer);
    if(match.code&&match.recipient===row.recipient)return 'MATCH';
   }catch{uncertain=true}
  }
  return uncertain?'INCONCLUSIVE':'NONE';
 }finally{
  try{if(db)await db.query('ROLLBACK')}finally{db?.release(true);await pool.end()}
 }
}
try{console.log('NFTree pilot availability '+await scan())}
catch{console.log('NFTree pilot availability INCONCLUSIVE');process.exitCode=1}
