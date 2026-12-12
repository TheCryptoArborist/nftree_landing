import {SuinsClient} from '@mysten/suins';
import { SuiGrpcClient } from '@mysten/sui/grpc';
const client = new SuiGrpcClient({ network:'mainnet', baseUrl:'https://fullnode.mainnet.sui.io:443' });
const community = '0xb84c1ae6317b16f2a72d269ad5caa5855f638aebcadfc9b6ae260026e14b6fa3';
const api = 'https://suinscommunities-mainnet-blue-api.mystenlabs.com/communities/treeonsui.sui/members';
const headers = {'Access-Control-Allow-Origin':'*'};
export async function directory(chain, get, signal, registry=new SuinsClient({client:chain,network:'mainnet'})) {
  const {object} = await chain.core.getObject({objectId:community,include:{json:true},signal});
  const config = object.json;
  if(config.name !== 'treeonsui.sui') throw Error('Community mismatch');
  let open=false;
  if(config.faucet_enabled && config.linked_domain_id){
    const record=await registry.getNameRecord(config.name).catch(()=>null);
    open=!!record && record.nftId===config.linked_domain_id && record.expirationTimestampMs>Date.now();
  }
  const records = new Map();
  let page = 1;
  for (;;) {
    const response = await get(api+'?limit=20&page='+page,{signal});
    if(!response.ok) throw Error('Directory unavailable');
    const {data,pagination} = await response.json();
    for(const row of data) {
      if(row.community_name==='treeonsui.sui' && /^[a-z0-9-]+\.treeonsui\.sui$/.test(row.name)) records.set(row.name,row);
    }
    if(!pagination.hasNextPage) break;
    if(++page>25) throw Error('Incomplete member list');
  }
  const members = [];
  const rows = [...records.values()];
  for(let i=0;i<rows.length;i+=8) {
    members.push(...await Promise.all(rows.slice(i,i+8).map(async row=>{
      const name = row.name.split('.')[0]+'@treeonsui';
      if(!row.is_expired && /^0x[a-f0-9]{64}$/.test(row.target_address)){
        const resolved = await chain.resolveNameServiceAddress({name:row.name,signal});
        if(resolved.address===row.target_address) return {name,address:resolved.address};
      }
      return {name};
    })));
  }
  return {members,open,checkedAt:new Date().toISOString()};
}
export default async request=>{
  if(request.method!=='GET')return new Response(null,{status:405,headers});
  try{
    const data=await directory(client,fetch,AbortSignal.timeout(13000));
    return Response.json(data,{headers:{...headers,'Cache-Control':'public,max-age=60'}});
  }catch{return Response.json({error:'Membership check unavailable.'},{status:503,headers:{...headers,'Cache-Control':'no-store'}})}
};
