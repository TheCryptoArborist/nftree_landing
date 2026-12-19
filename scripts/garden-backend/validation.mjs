import assert from 'node:assert/strict';
import test from 'node:test';
import {arenaRelease as arena,lockOrigin} from './server/arena-release.mjs';
import {check} from './server/arena-browser.mjs';
import {arenaStorage,getBattleByOnChainId,getPlayerStatsByAddress} from './server/battle-storage.ts';
import {GARDEN_BATTLES_TREE_LOCK_PACKAGE_ID} from './server/tree-power-eligibility.ts';
import {battleResult} from './server/weekly-arcade.mjs';
import {parsePendingQueueEntry} from './server/pvp-queue-telegram.ts';
import Database from 'better-sqlite3';
const mode=process.argv[2];
globalThis.location={origin:'https://nftree.net'};
const id=c=>'0x'+c.repeat(64),p=id('1'),q=id('2'),digest='A'.repeat(43);
const row={battleId:id('3'),player1:p,player2:q,winner:p,transactionDigest:digest,
  isBotBattle:false,battleVersion:'arena-pvp',targetGrowth:50,finishedAt:Date.now()};
if(mode==='legacy'||mode==='arena'){
 test(mode+' announcement, queue, inventory and result fixtures',async()=>{
  const result=await check(mode);
  console.log('Fixture assertions',JSON.stringify(result));
  assert.deepEqual(result,mode==='legacy'?{count:5,inventory:16}:{count:46,simulatedPosts:6});
 });
}
if(mode==='arena'){
 test('old locks retain their origin',()=>assert.equal(GARDEN_BATTLES_TREE_LOCK_PACKAGE_ID,lockOrigin));
 test('weekly results classify bot and PvP correctly',()=>{
   for(const [repr,game] of [[arena.pvp,'pvp'],[arena.bot,'garden']]){
    const result=battleResult({contents:{type:{repr},json:{winner:p,battle_id:row.battleId,
     player1:p,player2:q,player1_growth:50,player2_growth:12,last_move_ms:row.finishedAt,target_growth:50}}});
    assert.equal(result.game,game);
    assert.equal(result.players.length,game==='garden'?1:2);
   }
 });
 test('queue parser rejects crossed types and targets',()=>{
  const queue={targetGrowth:50,queueId:arena.queues[50],queueType:'v3'};
  const data={objectId:queue.queueId,version:1,previousTransaction:digest,type:arena.queueType,
   content:{fields:{target_growth:50,waiting:{vec:[{player:p,entry_fee_snapshot:'3000000000'}]}}}};
  assert.equal(parsePendingQueueEntry({data},queue).player,p);
  assert.throws(()=>parsePendingQueueEntry({data:{...data,type:'legacy'}},queue));
  assert.throws(()=>parsePendingQueueEntry({data},{...queue,targetGrowth:75}));
 });
 test('SQLite rolls back the entire batch, then saves two battles in one transaction',()=>{
  const store=arenaStorage();
  assert.throws(()=>store.commit(arena.pvp,'bad',[row,{...row,transactionDigest:null}]));
  assert.equal(store.load(arena.pvp),null);
  assert.equal(getBattleByOnChainId(row.battleId),null);
  store.commit(arena.pvp,'ok',[row,{...row,battleId:id('4')}]);
  assert.equal(store.load(arena.pvp),'ok');
  assert.equal(store.load(arena.bot),null);
  assert.equal(getPlayerStatsByAddress(p).wins,2);
 });
}
if(mode==='restart')test('persisted cursor, both receipts and replay after process restart',()=>{
 const store=arenaStorage();
 assert.equal(store.load(arena.pvp),'ok');
 store.commit(arena.pvp,'next',[row]);
 assert.equal(getPlayerStatsByAddress(p).wins,2);
 const db=new Database(process.env.GARDEN_BATTLES_DB_PATH,{readonly:true});
 assert.equal(db.prepare('SELECT count(*) AS n FROM arena_receipts WHERE digest=?').get(digest).n,2);
 db.close();
});
