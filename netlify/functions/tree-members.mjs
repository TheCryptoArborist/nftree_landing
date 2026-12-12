import {gameActivity} from '../lib/community-activity.mjs';
import {showcase} from '../lib/member-showcase.mjs';
import {holderName} from '../../scripts/holders/names.mjs';
import {getDatabase} from '@netlify/database';
import {SuiGrpcClient} from '@mysten/sui/grpc';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {saveMember,playerIdentity} from '../lib/member-core.mjs';
import {isAddress} from '../../public/collector-protocol.js';
import {loadGrove} from './grove-core.mjs';
const client=new SuiGrpcClient({network:'mainnet',baseUrl:'https://fullnode.mainnet.sui.io:443'});
const coinType='0x6c5a609f6d0288523ce4a6ed87d19ae127f62073ab75fd9b0b1c9b455d4895cf::tree::TREE';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'};
const reply=(status,data)=>Response.json(data,{status,headers});
async function art(owner){
 const {items}=await loadGrove(client,owner,AbortSignal.timeout(18000));
 return items.filter(item=>item.nftree).map(({id,name})=>({id,name}));
}
async function save(owner,nickname,avatar,revision,arcade,player,standings,activity,showcaseMonth){
 const db=getDatabase();
 const rows=revision===0
  ?await db.sql`INSERT INTO tree_members(owner,nickname,avatar,arcade,player,standings,activity,showcase_month) VALUES(${owner},${nickname},${avatar},${JSON.stringify(arcade||[])}::jsonb,${player??false},${standings??false},${activity??false},${showcaseMonth??''}) ON CONFLICT DO NOTHING RETURNING revision`
  :await db.sql`UPDATE tree_members SET showcase_month=COALESCE(${showcaseMonth??null}::text,CASE WHEN avatar=${avatar} THEN showcase_month ELSE '' END),activity=COALESCE(${activity??null}::boolean,activity),standings=COALESCE(${standings??null}::boolean,standings),player=COALESCE(${player??null}::boolean,player),nickname=${nickname},avatar=${avatar},arcade=COALESCE(${arcade===undefined?null:JSON.stringify(arcade)}::jsonb,arcade),revision=revision+1 WHERE owner=${owner} AND revision=${revision} RETURNING revision`;
 return rows[0];
}
export default async request=>{
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 const url=new URL(request.url),owner=url.searchParams.get('owner');
 try{
  if(request.method==='POST'){
   if(url.hostname!=='nftree.net'||request.headers.get('origin')!=='https://tree-token.xyz')return reply(403,{error:'Use the TREE community page.'});
   const raw=await request.text();
   if(raw.length>20000)return reply(413,{error:'Request too large.'});
   const body=JSON.parse(raw);
   return reply(...await saveMember(body,{art,save,verify:(message,signature,address)=>isValidPersonalMessageSignature(message,signature,{address,client}).catch(()=>false)}));
  }
  if(request.method!=='GET')return reply(405,{error:'Unsupported method.'});
  if(owner!==null&&!isAddress(owner))return reply(400,{error:'Invalid wallet.'});
  if(owner && url.searchParams.has('art'))return reply(200,{art:await art(owner)});
  const db=getDatabase();
  if(!owner&&url.searchParams.has('activity'))return reply(200,await gameActivity(db));
  if(!owner&&url.searchParams.has('board')){
   const wallets=url.searchParams.get('board').split(',');
   if(wallets.length>25||!wallets.every(isAddress))return reply(400,{error:'Invalid leaderboard wallets.'});
   const rows=await db.sql`SELECT owner FROM tree_members WHERE standings AND nickname IS NOT NULL AND owner=ANY(string_to_array(${wallets.join(',')},','))`;
   return reply(200,{enabled:rows.map(row=>row.owner)});
  }
  if(owner){
   const [row]=await db.sql`SELECT nickname,avatar,arcade,player,standings,activity,showcase_month,revision,join_order<=100 AS founding FROM tree_members WHERE owner=${owner}`;
   const board=url.searchParams.has('board');
   if(board&&(!row?.nickname||!row.standings))return reply(200,{boardMember:null});
   const game=board||url.searchParams.has('player');
   if(game&&!board&&(!row?.nickname||!row.player))return reply(200,{member:null});
   if(!row?.nickname)return reply(200,{revision:row?.revision||0,member:null});
   if(!game&&url.searchParams.has('brief'))return reply(200,{member:{nickname:row.nickname,founding:row.founding}});
   const detailed=game||url.searchParams.has('profile');
   const [holder,scan,collector,identity]=await Promise.all([
    game?null:client.getBalance({owner,coinType,signal:AbortSignal.timeout(5000)}).then(x=>BigInt(x.balance.balance)>0n).catch(()=>null),
    row.avatar||detailed?loadGrove(client,owner,AbortSignal.timeout(18000)).catch(()=>null):null,
    detailed&&!game?db.sql`SELECT profile FROM nftree_collector_profiles WHERE owner=${owner}`.then(rows=>rows[0]?.profile).catch(()=>null):null,
    detailed?holderName(client,owner,AbortSignal.timeout(5000)):null
   ]);
   const avatar=scan?.items.some(i=>i.nftree&&i.id===row.avatar)?row.avatar:'';
   const member={owner,nickname:row.nickname,avatar,holder,player:row.player,standings:row.standings,activity:row.activity,showcaseMonth:avatar?row.showcase_month:'',arcade:row.arcade,founding:row.founding};
   if(detailed)Object.assign(member,showcase(scan,collector,avatar),identity);
   if(board)return reply(200,{boardMember:playerIdentity(member,true)});
   if(game)return reply(200,{member:playerIdentity(member)});
   return reply(200,{revision:row.revision,member});
  }
  const after=url.searchParams.get('after')||'';
  if(after&&!isAddress(after))return reply(400,{error:'Invalid cursor.'});
  const rows=await db.sql`SELECT owner,nickname,avatar,showcase_month AS "showcaseMonth",join_order<=100 AS founding FROM tree_members WHERE nickname IS NOT NULL AND owner>${after} ORDER BY owner LIMIT 101`;
  const latest=after?undefined:await db.sql`SELECT owner,joined_on::text AS day FROM tree_members
    WHERE nickname IS NOT NULL AND (join_order>0 OR
      (SELECT count(*) FROM tree_members WHERE join_order=0)=1)
    ORDER BY join_order DESC LIMIT 4`;
  const milestone=after?undefined:(await db.sql`SELECT least(registrations,100) AS progress FROM tree_registration_count WHERE singleton`)[0]?.progress;
  return reply(200,{milestone,joins:latest,latest:latest?.map(r=>r.owner),members:rows.slice(0,100),next:rows.length>100?rows[99].owner:null});
 }catch(e){
  if(e.code==='23505')return reply(409,{error:'That name is already in use.'});
  if(e instanceof SyntaxError)return reply(400,{error:'Invalid request.'});
  return reply(503,{error:'Community service temporarily unavailable. Try again.'});
 }
};
