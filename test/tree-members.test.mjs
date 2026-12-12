import test from 'node:test';
import assert from 'node:assert/strict';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {memberMessage,saveMember} from '../netlify/lib/member-core.mjs';
test('membership requires the correct personal signature, fresh revision and owned art',async()=>{
 const key=Ed25519Keypair.generate(),owner=key.toSuiAddress(),avatar='0x'+'b'.repeat(64);
 let revision=0;
 const options={verify:(msg,sig,address)=>isValidPersonalMessageSignature(msg,sig,{address}),save:async(o,n,a,r)=>revision===r?{revision:++revision}:null,art:async()=>[{id:avatar}]};
 const sign=async data=>({...data,signature:(await key.signPersonalMessage(new TextEncoder().encode(memberMessage(data)))).signature});
 const body=await sign({owner,avatar,nickname:'Oak',action:'publish',issuedAt:Date.now(),revision});
 for(const patch of [{nickname:'Other'},{owner:avatar},{avatar:''}]){
  assert.equal((await saveMember({...body,...patch},options))[0],403);
 }
 assert.equal((await saveMember(body,{...options,now:body.issuedAt+300001}))[0],403);
 assert.equal((await saveMember(body,{...options,art:async()=>[]}))[0],409);
 assert.equal((await saveMember(body,options))[0],200);
 assert.equal((await saveMember(body,options))[0],409);
 const leave=await sign({...body,action:'leave',nickname:'',avatar:'',revision});
 assert.equal((await saveMember(leave,options))[0],200);
 assert.equal((await saveMember(body,options))[0],409);
 for(const nickname of ['admin','name@treeonsui','foo.sui','<img>'])assert.throws(()=>memberMessage({...body,nickname}));
});
