import {deliveryKey} from './pvp-delivery.mjs';

export const updateType='0x9a80317a43e1d59a4d13f9771a003b773153d729e79da329fa1793d301042edf::battle::PvpBattleV3Update';
export const rerollPackage='0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec';
export const treeType='0x6c5a609f6d0288523ce4a6ed87d19ae127f62073ab75fd9b0b1c9b455d4895cf::tree::TREE';
const arena='https://nftree.net/battle/pvp', practice='https://nftree.net/battle/';
const address=x=>typeof x==='string' && /^0x[0-9a-f]{64}$/i.test(x) ? x.toLowerCase() : null;
function winner(x){
  if(x===null)return null;
  const v=x?.vec??x?.fields?.vec??x?.fields?.value??x?.value??x;
  if(Array.isArray(v)&&!v.length)return null;
  return address(Array.isArray(v)&&v.length===1?v[0]:v)??false;
}
const score=x=>/^(0|[1-9]\d{0,5})$/.test(String(x))?Number(x):null;

export function candidate(node,queues,since,now){
  const at=Date.parse(node.timestamp), j=node.contents?.json;
  if(node.contents?.type?.repr!==updateType||!j||!Number.isFinite(at)||at<since||at>now+5000||
     node.transaction?.effects?.status!=='SUCCESS'||!node.transaction.digest)return;
  const p=address(j.player1), q=address(j.player2), id=address(j.battle_id);
  const a=score(j.player1_growth), b=score(j.player2_growth), target=score(j.target_growth);
  const win=winner(j.winner);
  if(!id||!p||!q||p===q||a===null||b===null||!queues.some(r=>r.targetGrowth===target))return;
  if(win!==null&&win!==p&&win!==q)return;
  const sender=address(node.sender?.address);
  const slot=sender===p?1:sender===q?2:0;
  const reroll=!win&&slot&&j['p'+slot+'_reroll_used']===true;
  if(!win&&(now-at>120000||(!reroll&&(a||b||j.p1_reroll_used||j.p2_reroll_used))))return;
  if(reroll)return {id,at,p,q,a,b,target,win,slot,sender,phase:'reroll',digest:node.transaction.digest};
  if(now-at>600000)return;
  return {id,at,p,q,a,b,target,win,phase:win?'victory':'accepted',digest:node.transaction.digest};
}

function joined(tx,queue){
  const pt=tx?.kind?.programmableTransaction;
  return pt?.commands?.some(({moveCall:c})=>c?.module==='matchmaking'&&
    /^join_queue_v3(_with_fifth_move)?(_from_kiosk)?$/.test(c.function)&&
    c.arguments?.some(arg=>arg.kind==='INPUT'&&pt.inputs?.[arg.input]?.kind==='SHARED'&&
      address(pt.inputs[arg.input].objectId)===queue));
}
export async function confirm(e,queues,getTx,getObject){
  if(e.phase==='reroll'){
    // Usage flags stay true on later moves. Require the exact paid call on this battle.
    const tx=await getTx(e.digest), pt=tx?.kind?.programmableTransaction;
    if(address(tx?.sender)!==e.sender||!pt?.commands?.some(({moveCall:c})=>{
      const arg=c?.arguments?.[0], input=pt.inputs?.[arg?.input];
      return c?.package===rerollPackage&&c.module==='battle'&&c.function==='reroll_pvp_v3_moves'&&
        c.typeArguments?.[0]===treeType&&arg?.kind==='INPUT'&&input?.kind==='SHARED'&&address(input.objectId)===e.id;
    }))return;
    return e;
  }
  if(!e.win&&!joined(await getTx(e.digest),queues.find(r=>r.targetGrowth===e.target).queueId))return;
  const obj=(await getObject({id:e.id})).data, f=obj.content.fields;
  if(address(obj.objectId)!==e.id||!obj.type.endsWith('::battle::PvpBattleV3')||
     address(f.player1)!==e.p||address(f.player2)!==e.q||score(f.target_growth)!==e.target)return;
  if(f.finished!==!!e.win||winner(f.winner)!==e.win||
     (e.win&&(score(f.p1_growth)!==e.a||score(f.p2_growth)!==e.b)))return;
  const mist=String(f.winner_payout);
  if(!/^[1-9]\d{0,19}$/.test(mist))return;
  const prize=String(BigInt(mist)/1000000000n)+('.'+mist.slice(-9).padStart(9,'0')).replace(/0+$/,'').replace(/\.$/,'');
  return {...e,prize};
}

export async function poster(e,resolve){
  async function label(wallet){
    const name=await Promise.resolve().then(()=>resolve(wallet)).catch(()=>null);
    return typeof name==='string'&&/^[a-z0-9.-]{1,52}\.sui$/i.test(name)?name:wallet.slice(0,8)+'…'+wallet.slice(-6);
  }
  const [p,q]=await Promise.all([label(e.p),label(e.q)]);
  const headline=e.phase==='reroll'?
    '🔄 <b>TREE reroll!</b>\n\n'+(e.slot===1?p:q)+' used TREE to reroll against '+(e.slot===1?q:p)+'.\nSame turn, fresh hand. Will it turn the tide?':
    e.win?
    '👑 <b>VICTORY! '+(e.win===e.p?p:q)+' wins '+e.prize+' SUI!</b>\n\nFinal Growth\n'+p+' · '+e.a+'   vs   '+q+' · '+e.b+'\n\nWho’s next?':
    '⚔️ <b>Challenge accepted! The battle is on!</b>\n\n'+p+' vs '+q+'\nFirst to '+e.target+' Growth · '+e.prize+' SUI up for grabs\n\nWho’s your pick?';
  return {
    photo:practice+'assets/arena/'+e.phase+'.jpg',
    text:headline+'\n'+arena+'\n\nWant to try Garden Battles for free? No wallet needed.\n'+practice,
    replyMarkup:{inline_keyboard:[[{text:'⚔️ PvP Arena',url:arena},{text:'🌱 Free Practice',url:practice}]]}
  };
}

export function eventSource(endpoint){
  async function query(query,variables){
    const res=await fetch(endpoint||'https://graphql.mainnet.sui.io/graphql',{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
      body:JSON.stringify({query,variables})
    });
    const body=await res.json();
    if(!res.ok||body.errors?.length||!body.data)throw Error('Battle read unavailable');
    return body.data;
  }
  return {
    async page(before){
      return (await query(`query PvPUpdates($filter:EventFilter!,$before:String){
        events(filter:$filter,last:30,before:$before){
          pageInfo{hasPreviousPage startCursor}
          nodes{timestamp sender{address} transaction{digest effects{status}} contents{type{repr} json}}
        }}`,{filter:{type:updateType},before})).events;
    },
    async getTx(digest){
      return (await query('query Join($digest:String!){transaction(digest:$digest){transactionJson}}',{digest})).transaction.transactionJson;
    }
  };
}

// Keep a rolling overlap for delayed indexing and short outages. Never replay pre-install games.
export function makePoller({db,queues,routes,page,getTx,getObject,resolve,send,now=Date.now}){
  db.exec(`CREATE TABLE IF NOT EXISTS pvp_launch(singleton INTEGER PRIMARY KEY, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pvp_posts(
      battle TEXT, phase TEXT, route TEXT, at INTEGER, attempts INTEGER DEFAULT 0,
      due INTEGER, receipt TEXT, PRIMARY KEY(battle,phase,route))`);
  db.prepare('INSERT OR IGNORE INTO pvp_launch VALUES(1,?)').run(now());
  const launch=db.prepare('SELECT at FROM pvp_launch WHERE singleton=1').get().at;
  const seed=db.prepare('INSERT OR IGNORE INTO pvp_posts(battle,phase,route,at,due) VALUES(?,?,?,?,0)');
  const due=db.prepare('SELECT route FROM pvp_posts WHERE battle=? AND phase=? AND due<=? AND attempts<3');
  const claim=db.prepare('UPDATE pvp_posts SET due=NULL,attempts=attempts+1 WHERE battle=? AND phase=? AND route=? AND due<=? AND attempts<3');
  const save=db.prepare('UPDATE pvp_posts SET receipt=?,due=? WHERE battle=? AND phase=? AND route=?');
  const prune=db.prepare('DELETE FROM pvp_posts WHERE at<?');
  const txCache=new Map();
  async function lookup(digest){
    if(txCache.has(digest))return txCache.get(digest);
    const tx=await getTx(digest);
    if(tx){
      if(txCache.size>=128)txCache.delete(txCache.keys().next().value);
      txCache.set(digest,tx);
    }
    return tx;
  }
  let busy=false;
  return async function poll(){
    if(busy)return;
    busy=true;
    try{
      const time=now(), since=Math.max(launch,time-600000);
      prune.run(time-7*86400000);
      const batch=new Map(), rerolls=new Map();
      let before=null;
      for(let i=0;i<10;i++){
        const {nodes,pageInfo}=await page(before);
        for(const n of nodes){
          const e=candidate(n,queues,since,time);
          if(e?.phase==='reroll'){
            rerolls.set(e.digest+e.id,e);
            continue;
          }
          if(e&&(!batch.has(e.id)||e.win||(!batch.get(e.id).win&&e.at<batch.get(e.id).at)))batch.set(e.id,e);
        }
        if(!pageInfo.hasPreviousPage||!nodes.length||Date.parse(nodes[0].timestamp)<since)break;
        before=pageInfo.startCursor;
      }
      const timeline=[...batch.values(),...rerolls.values()].sort((a,b)=>a.at-b.at);
      for(const e of timeline){
        const kind=e.slot?'reroll'+e.slot:e.phase;
        try{
          for(const r of routes)seed.run(e.id,kind,deliveryKey(r),e.at);
          const pending=due.all(e.id,kind,now());
          if(!pending.length)continue;
          const verified=await confirm(e,queues,lookup,getObject);
          if(!verified)continue;
          const payload=await poster(verified,resolve);
          for(const r of routes){
            const key=deliveryKey(r), args=[e.id,kind,key];
            if(!pending.some(row=>row.route===key)||now()-e.at>(e.win?600000:120000)||
              !claim.run(...args,now()).changes)continue;
            // Unknown delivery stays claimed. Only retry a definite Telegram refusal.
            try{
              const result=await send({...r,...payload});
              if(!result?.messageId)throw Error('Missing receipt');
              save.run(result.messageId,null,...args);
              console.info('[telegram] PvP',e.phase,'confirmed',r.label,result.messageId);
            }catch(err){
              if(Number.isFinite(err?.retry)&&err.retry>0)save.run(null,now()+err.retry*1000,...args);
              console.warn('[telegram] PvP',e.phase,'unconfirmed',r.label);
            }
          }
        }catch{console.warn('[telegram] PvP battle verification unavailable')}
      }
    }catch{console.warn('[telegram] PvP event feed unavailable')}
    finally{busy=false}
  };
}
