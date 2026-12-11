import {getDatabase} from '@netlify/database';
import {SuiGrpcClient} from '@mysten/sui/grpc';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {createCollectorHandler} from './collector-core.mjs';
import {loadGrove} from './grove-core.mjs';
import {holderName} from '../../scripts/holders/names.mjs';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL||'https://fullnode.mainnet.sui.io:443'});
export default createCollectorHandler({
 store:{
  async read(owner){const rows=await getDatabase().sql`SELECT profile, revision FROM nftree_collector_profiles WHERE owner=${owner}`;return rows[0]||null;},
  async save(owner,profile,revision){
   const db=getDatabase(),data=JSON.stringify(profile);
   const rows=revision===0
    ?await db.sql`INSERT INTO nftree_collector_profiles (owner,profile) VALUES (${owner},${data}::jsonb) ON CONFLICT (owner) DO NOTHING RETURNING revision`
    :await db.sql`UPDATE nftree_collector_profiles SET profile=${data}::jsonb,revision=revision+1,updated_at=now() WHERE owner=${owner} AND revision=${revision} RETURNING revision`;
   return rows[0]||null;
  }
 },
 verify:(message,signature,address)=>isValidPersonalMessageSignature(message,signature,{address,client}).catch(()=>false),
 loadCollection:owner=>loadGrove(client,owner,AbortSignal.timeout(20000)),
 resolveName:owner=>holderName(client,owner,AbortSignal.timeout(6000)),
 writable:request=>['nftree.net','www.nftree.net'].includes(new URL(request.url).hostname),
});
