import {directory} from '../netlify/functions/tree-community.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('checks current destinations, hides stale wallet mappings and requires a linked domain for claims',async()=>{
 const address='0x'+'a'.repeat(64);
 const chain={core:{getObject:async()=>({object:{json:{name:'treeonsui.sui',faucet_enabled:true,linked_domain_id:null}}})},resolveNameServiceAddress:async({name})=>({address:name.startsWith('current.')?address:null})};
 const get=async url=>{const first=url.endsWith('page=1');return Response.json({data:[{community_name:'treeonsui.sui',name:(first?'old':'current')+'.treeonsui.sui',target_address:address,is_expired:false}],pagination:{hasNextPage:first}})};
 const result=await directory(chain,get);
 assert.equal(result.open,false);
 assert.deepEqual(result.members,[{name:'old@treeonsui'},{name:'current@treeonsui',address}]);
});
