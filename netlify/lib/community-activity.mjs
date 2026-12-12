import {isAddress} from '../../public/collector-protocol.js';

const badges={
 legend:'Legend',veteran:'Veteran',battle_hardened:'Battle Hardened',
 undefeated:'Undefeated',hot_streak:'Hot Streak',sharp_pruner:'Sharp Pruner',
 never_give_up:'Never Give Up',social_butterfly:'Social Butterfly',first_blood:'First Blood'
};
const modes=['bot','pvp','overall'];

// Only the leaderboard can supply achievements. Never infer a wallet from a name.
export function highlights(boards,owners,now=Date.now()){
 const events=[];
 for(const mode of modes){
  const board=boards[mode];
  if(board?.mode!==mode||!Array.isArray(board.leaderboard))continue;
  for(const row of board.leaderboard){
   const owner=typeof row?.address==='string'?row.address.toLowerCase():'';
   if(!isAddress(owner)||!owners.has(owner)||row.mode!==mode||row.ranked!==true)continue;
   if(mode==='overall'){
    const badge=Array.isArray(row.badges)&&Object.keys(badges).find(key=>row.badges.includes(key));
    if(badge)events.push({owner,mode,badge:badges[badge]});
   }else if(row.recent_result==='Win'&&Number.isSafeInteger(row.last_played)&&
     row.last_played<=now&&row.last_played>=now-7*86400000){
    events.push({owner,mode,day:new Date(row.last_played).toISOString().slice(0,10)});
   }
  }
 }
 const seen=new Set();
 return events.sort((a,b)=>(b.day||'').localeCompare(a.day||'')).filter(event=>{
  if(seen.has(event.owner))return false;
  seen.add(event.owner);return true;
 }).slice(0,4);
}

export async function gameActivity(db,request=fetch){
 if(!(await db.sql`SELECT 1 FROM tree_members WHERE activity AND nickname IS NOT NULL LIMIT 1`).length)
  return {games:[],partial:false};
 const boards={};
 await Promise.all(modes.map(async mode=>{
  try{
   const response=await request('https://gardenbattles-production.up.railway.app/api/leaderboard?limit=100&offset=0&mode='+mode,
    {redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!response.ok)return;
   const board=await response.json();
   if(board?.mode===mode&&Array.isArray(board.leaderboard))boards[mode]=board;
  }catch{/* Retain other modes when one board is unavailable. */}
 }));
 const candidates=Object.values(boards).flatMap(board=>board.leaderboard.map(row=>row?.address?.toLowerCase?.())).filter(isAddress);
 const partial=Object.keys(boards).length!==modes.length;
 if(!candidates.length)return {games:[],partial};
 // Check consent after the external reads, including removals during a slow request.
 const rows=await db.sql`SELECT owner FROM tree_members WHERE activity AND nickname IS NOT NULL AND owner=ANY(string_to_array(${candidates.join(',')},','))`;
 return {games:highlights(boards,new Set(rows.map(row=>row.owner))),partial};
}
