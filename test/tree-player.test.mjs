import test from 'node:test';
import assert from 'node:assert/strict';
import {memberMessage,saveMember,playerIdentity} from '../netlify/lib/member-core.mjs';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
test('game visibility is signed, optional and cleared when leaving',async()=>{
 const key=Ed25519Keypair.generate(),owner=key.toSuiAddress();
 const original={owner,nickname:'Ash',avatar:'',revision:1,action:'publish',issuedAt:Date.now(),arcade:[]};
 const opts={verify:(msg,sig,address)=>isValidPersonalMessageSignature(msg,sig,{address}),save:async(...args)=>({player:args[5]})};
 const signed=async body=>({...body,signature:(await key.signPersonalMessage(new TextEncoder().encode(memberMessage(body)))).signature});
 const old=await signed(original);
 assert.equal((await saveMember({...old,player:true},opts))[0],403);
 for(const player of [true,false]){
  const req=await signed({...original,player});
  assert.deepEqual(await saveMember(req,opts),[200,{player}]);
  assert.equal((await saveMember({...req,player:!player},opts))[0],403);
 }
 assert.throws(()=>memberMessage({...original,player:'true'}));
 assert.deepEqual(await saveMember(await signed({...original,nickname:'',arcade:undefined,action:'leave'}),opts),[200,{player:false}]);
});
test('only expose opted-in, verified, display-only identity',()=>{
 const m={owner:'0x'+'a'.repeat(64),nickname:'Ash',avatar:'',founding:true,suinsName:'oak.sui',holder:true,arcade:['sapling'],bio:'test',highlight:{rarity:'Epic'}};
 assert.equal(playerIdentity(m),null);
 assert.equal(playerIdentity({...m,player:false}),null);
 assert.deepEqual(playerIdentity({...m,player:true}),{owner:m.owner,nickname:'Ash',avatar:'',founding:true,suinsName:null,rarity:'Epic'});
 assert.equal(playerIdentity({...m,player:true,nameStatus:'verified'}).suinsName,'oak.sui');
});
test('public attribution is signed independently of the personal setting',async()=>{
 const key=Ed25519Keypair.generate(),owner=key.toSuiAddress();
 const profile={owner,nickname:'Ash',avatar:'',revision:1,action:'publish',issuedAt:Date.now(),player:true};
 const opts={verify:(msg,sig,address)=>isValidPersonalMessageSignature(msg,sig,{address}),save:async(...args)=>({standings:args[6]})};
 const sign=async body=>({...body,signature:(await key.signPersonalMessage(new TextEncoder().encode(memberMessage(body)))).signature});
 assert.equal(playerIdentity(profile,true),null);
 assert.equal((await saveMember({...await sign(profile),standings:true},opts))[0],403);
 for(const standings of [true,false]){
  const req=await sign({...profile,player:false,standings});
  assert.deepEqual(await saveMember(req,opts),[200,{standings}]);
  assert.equal((await saveMember({...req,standings:!standings},opts))[0],403);
  assert.equal(playerIdentity(req),null);
  assert.equal(!!playerIdentity(req,true),standings);
 }
 assert.throws(()=>memberMessage({...profile,standings:'true'}));
 assert.deepEqual(await saveMember(await sign({...profile,nickname:'',player:undefined,action:'leave'}),opts),[200,{standings:false}]);
});

test('automatic player art respects owner choice and independent sharing settings',()=>{
 const m={player:true,highlight:{id:'rare'},featured:[{id:'first'}]};
 assert.equal(playerIdentity(m).avatar,'rare');
 assert.equal(playerIdentity(m,true),null);
 assert.equal(playerIdentity({...m,standings:true,avatar:'chosen'},true).avatar,'chosen');
 assert.equal(playerIdentity({...m,highlight:null}).avatar,'first');
 assert.equal(playerIdentity({player:true}).avatar,'');
});
