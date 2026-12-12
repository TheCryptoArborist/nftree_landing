import test from 'node:test';
import assert from 'node:assert/strict';
import {memberMessage,saveMember} from '../netlify/lib/member-core.mjs';
test('Arcade sharing requires explicit signed badge choices and removal clears them',async()=>{
 const body={owner:'0x'+'c'.repeat(64),nickname:'Pine',avatar:'',revision:2,issuedAt:Date.now(),action:'publish',arcade:['sapling']};
 const opts={verify:async(msg,sig)=>new TextDecoder().decode(msg)===sig,save:async(...args)=>({arcade:args[4]})};
 const signature=memberMessage(body);
 assert.equal((await saveMember({...body,signature,arcade:['seedling']},opts))[0],403);
 for(const arcade of [null,['staff'],['sapling','sapling']])assert.throws(()=>memberMessage({...body,arcade}));
 assert.deepEqual(await saveMember({...body,signature},opts),[200,{arcade:['sapling']}]);
 const leave={...body,arcade:undefined,action:'leave',nickname:''};
 assert.deepEqual(await saveMember({...leave,signature:memberMessage(leave)},opts),[200,{arcade:[]}]);
});
