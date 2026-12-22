import {audit} from './audited-supply.js';
import {validRanking} from './holder-policy.js';
import {renderStats} from './collection-stats.js';

async function get(path){
 try{
  const r=await fetch(path,{cache:'no-cache',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(r.status===200)return await r.json();
 }catch{/* A missing feed leaves the dated audit visible. */}
 return null;
}
async function start(host){
 const row=await get('/data/nftree-holders.json');
 const fixed={audit,datedOnly:true};
 if(validRanking(row)&&!row.unresolvedCount&&+row.checkpoint>=audit.checkpoint&&
    (+row.checkpoint!==audit.checkpoint||(row.snapshotTime===audit.asOf&&row.totalNFTrees+audit.reserve+audit.listings===audit.total))){
  Object.assign(fixed,{holders:row.totalHolders,circulating:row.circulating,holderCheckpoint:row.checkpoint,holdersAt:Date.parse(row.snapshotTime)});
 }
 renderStats(host,fixed);
 host.hidden=false;
}
const host=document.getElementById('collectionStats');
if(host&&['/','/marketplace','/marketplace/','/index.html','/marketplace/index.html'].includes(location.pathname))start(host);
