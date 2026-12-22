import {destinations} from './allocation.js';

export const admin='0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';
export const PROJECT_WALLETS=Object.freeze([admin,...destinations]);

// The ranking and statistics service must agree on the entire exclusion set.
export function validRanking(row){
 const integer=x=>Number.isSafeInteger(x)&&x>=0;
 if(!Array.isArray(row?.excludedWallets)||row.excludedWallets.length!==PROJECT_WALLETS.length||
    !PROJECT_WALLETS.every(a=>row.excludedWallets.includes(a))||
    ![row.totalNFTrees,row.totalHolders,row.excludedCount,row.unresolvedCount,row.circulating].every(integer)||
    row.totalNFTrees!==row.circulating+row.excludedCount+row.unresolvedCount||
    row.totalHolders>row.circulating||!Array.isArray(row.holders)||
    row.holders.length!==Math.min(10,row.totalHolders)||
    !Number.isSafeInteger(+row.checkpoint)||+row.checkpoint<1||!Number.isFinite(Date.parse(row.snapshotTime)))return false;
 const seen=new Set();
 let rank=0,previous=Infinity,total=0;
 for(const [i,h] of row.holders.entries()){
  if(!/^0x[a-f0-9]{64}$/.test(h.owner)||PROJECT_WALLETS.includes(h.owner)||seen.has(h.owner)||
     !integer(h.count)||!h.count||h.count>previous)return false;
  if(h.count!==previous)rank=i+1;
  if(h.rank!==rank)return false;
  total+=h.count;previous=h.count;seen.add(h.owner);
 }
 return row.totalHolders<=10?total===row.circulating:total+row.totalHolders-10<=row.circulating;
}
