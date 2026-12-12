import test from 'node:test';
import assert from 'node:assert/strict';
import {highlights,gameActivity} from '../netlify/lib/community-activity.mjs';
import {saveMember,memberMessage} from '../netlify/lib/member-core.mjs';
const owner='0x'+'a'.repeat(64),other='0x'+'b'.repeat(64);
const now=Date.UTC(2026,11,12);
const win={address:owner,mode:'bot',ranked:true,last_played:now,recent_result:'Win'};
const bot={mode:'bot',leaderboard:[win]};
const overall={mode:'overall',leaderboard:[{address:owner,ranked:true,mode:'overall',badges:['bogus','veteran']}]};
test('deduplicate confirmed ranked wins, exclude mismatches and stale or invented results',()=>{
 const owners=new Set([owner]);
 assert.deepEqual(highlights({bot,overall},owners,now),[{owner,mode:'bot',day:'2026-12-12'}]);
 assert.deepEqual(highlights({bot,overall},new Set(),now),[]);
 assert.deepEqual(highlights({overall},owners,now),[{owner,mode:'overall',badge:'Veteran'}]);
 for(const patch of [{address:other},{address:null},{ranked:false},{mode:'pvp'},{last_played:now+1},{last_played:now-8*86400000},{recent_result:'Loss'}])
  assert.deepEqual(highlights({bot:{...bot,leaderboard:[{...win,...patch}]}},owners,now),[]);
});
test('skip requests without consent, recheck before publishing and tolerate partial results',async()=>{
 const db={sql:async()=>[]};
 let requests=0;
 const fetch=async url=>{requests++;if(url.endsWith('overall'))return Response.json(overall);throw Error()};
 assert.deepEqual(await gameActivity(db,fetch),{games:[],partial:false});
 assert.equal(requests,0);
 db.sql=async()=>[{owner}];
 assert.deepEqual(await gameActivity(db,fetch),{games:[{owner,mode:'overall',badge:'Veteran'}],partial:true});
 db.sql=async ([sql])=>sql.includes('LIMIT')?[{owner}]:[];
 assert.deepEqual(await gameActivity(db,fetch),{games:[],partial:true});
});
test('public standings cannot authorize game feed, leaving revokes sharing',async()=>{
 const body={owner,nickname:'Oak',avatar:'',revision:1,action:'publish',standings:true,issuedAt:now};
 const opts={now,verify:async(msg,sig)=>new TextDecoder().decode(msg)===sig,save:async(...args)=>({activity:args[7]})};
 const signed=b=>({...b,signature:memberMessage(b)});
 assert.equal((await saveMember({...signed(body),activity:true},opts))[0],403);
 for(const activity of [false,true]){
  const req=signed({...body,activity});
  assert.deepEqual(await saveMember(req,opts),[200,{activity}]);
  assert.equal((await saveMember({...req,activity:!activity},opts))[0],403);
 }
 assert.throws(()=>memberMessage({...body,activity:'yes'}));
 assert.deepEqual(await saveMember(signed({...body,nickname:'',standings:undefined,action:'leave'}),opts),[200,{activity:false}]);
});
