import test from 'node:test';
import assert from 'node:assert/strict';
import {saveMember,memberMessage} from '../netlify/lib/member-core.mjs';
const owner='0x'+'a'.repeat(64),avatar='0x'+'b'.repeat(64),now=Date.UTC(2026,11,31,23,59);
const body={owner,nickname:'Oak',avatar,revision:1,action:'publish',issuedAt:now};
const opts={now,verify:async(msg,sig)=>new TextDecoder().decode(msg)===sig,art:async()=>[{id:avatar}],save:async(...args)=>({month:args[8]})};
const signed=b=>({...b,signature:memberMessage(b)});
test('only signed, current, owned avatars qualify for monthly display',async()=>{
 const entry=signed({...body,showcaseMonth:'2026-12'});
 assert.deepEqual(await saveMember(entry,opts),[200,{month:'2026-12'}]);
 assert.equal((await saveMember(entry,{...opts,now:now+60000}))[0],409);
 assert.equal((await saveMember(entry,{...opts,art:async()=>[]}))[0],409);
 assert.equal((await saveMember({...signed(body),showcaseMonth:'2026-12'},opts))[0],403);
 assert.throws(()=>signed({...body,avatar:'',showcaseMonth:'2026-12'}));
 assert.throws(()=>signed({...body,showcaseMonth:'2026-13'}));
 assert.deepEqual(await saveMember(signed({...body,showcaseMonth:''}),opts),[200,{month:''}]);
 assert.deepEqual(await saveMember(signed({...body,action:'leave',avatar:'',nickname:''}),opts),[200,{month:''}]);
});
