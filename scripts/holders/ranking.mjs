import {PROJECT_WALLETS} from '../../public/marketplace/holder-policy.js';
export {PROJECT_WALLETS};
export function rankHolders(snapshot) {
  if (!snapshot.complete || !snapshot.checkpoint || !Array.isArray(snapshot.nftrees) || !Array.isArray(snapshot.unresolved)) throw new Error('A complete ownership scan is required.');
  const holders = new Map(), seen = new Set(); let excludedCount = 0;
  for (const nft of snapshot.nftrees) {
    if (seen.has(nft.nftreeObjectId)) throw new Error('Duplicate NFT in snapshot');
    seen.add(nft.nftreeObjectId);
    if (!/^0x[a-f0-9]{64}$/.test(nft.ownerAddress) || nft.confidence !== 'verified-at-checkpoint') throw new Error('Unverified holder');
    if (PROJECT_WALLETS.includes(nft.ownerAddress)) { excludedCount++; continue; }
    const row=holders.get(nft.ownerAddress)||{owner:nft.ownerAddress,count:0,ids:[]};row.count++;row.ids.push(nft.nftreeObjectId);holders.set(row.owner,row);
  }
  const rows=[...holders.values()].sort((a,b)=>b.count-a.count||a.owner.localeCompare(b.owner));
  let rank=0,previous=-1;
  return {snapshotTime:snapshot.snapshotTime,checkpoint:snapshot.checkpoint,generatedAt:new Date().toISOString(),circulating:rows.reduce((sum,row)=>sum+row.count,0),totalHolders:rows.length,totalNFTrees:snapshot.nftrees.length+snapshot.unresolved.length,excludedCount,unresolvedCount:snapshot.unresolved.length,excludedWallets:PROJECT_WALLETS,holders:rows.slice(0,10).map((row,i)=>{if(row.count!==previous)rank=i+1;previous=row.count;return {...row,rank};})};
}
