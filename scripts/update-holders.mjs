import fs from 'node:fs/promises';
import { holderName } from './holders/names.mjs';
import { readAutomaticHolderSnapshot } from './holders/ownership.mjs';
import { rankHolders, PROJECT_WALLETS } from './holders/ranking.mjs';
import { NFTREE_TYPE, galleryItem } from '../netlify/functions/grove-core.mjs';
import { SuiGrpcClient } from '@mysten/sui/grpc';
const snapshot=await readAutomaticHolderSnapshot({nftreeType:NFTREE_TYPE,projectWallets:PROJECT_WALLETS,signal:AbortSignal.timeout(25*60*1000)});
const result=rankHolders(snapshot);
const client=new SuiGrpcClient({network:'mainnet',baseUrl:'https://fullnode.mainnet.sui.io:443'});
for(const holder of result.holders){
  holder.previews=[];
  try {
    const response=await client.getObjects({objectIds:holder.ids.slice(0,50),include:{json:true,display:true},signal:AbortSignal.timeout(15000)});
    holder.previews=response.objects.map(o=>galleryItem(o)).filter(x=>x?.nftree).sort((a,b)=>(({common:0,rare:1,epic:2,legendary:3,mythic:4,"one of one":5})[b.rarity.toLowerCase()]||0)-(({common:0,rare:1,epic:2,legendary:3,mythic:4,"one of one":5})[a.rarity.toLowerCase()]||0)).slice(0,3).map(({id,name,image,rarity})=>({id,name,image,rarity}));
  } catch { /* Counts remain verified when optional artwork previews are unavailable. */ }
  Object.assign(holder,await holderName(client,holder.owner,AbortSignal.timeout(12000)));
  delete holder.ids;
}
result.namesFetchedAt=new Date().toISOString();
await fs.mkdir('public/data',{recursive:true});
await fs.writeFile('public/data/nftree-holders.json.tmp',JSON.stringify(result,null,2)+'\n');
await fs.rename('public/data/nftree-holders.json.tmp','public/data/nftree-holders.json');
console.log(JSON.stringify({holders:result.totalHolders,objects:result.totalNFTrees,unresolved:result.unresolvedCount,snapshotTime:result.snapshotTime}));
