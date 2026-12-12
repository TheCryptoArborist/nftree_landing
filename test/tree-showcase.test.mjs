import test from 'node:test';
import assert from 'node:assert/strict';
import {showcase} from '../netlify/lib/member-showcase.mjs';
test('member showcase excludes transferred and unrelated objects, deduplicates and respects curation',()=>{
 const items=['A','B','C','D','other'].map(id=>({id,nftree:id!=='other',rarity:'Epic'}));
 const view=showcase({items,warnings:['partial']},{showcase:['sold','D','other'],avatar:'A'},'B');
 assert.deepEqual(view.featured.map(x=>x.id),['D','B','A']);
 assert.deepEqual(view.tiers,[['Epic',4]]);
 assert.equal(view.partial,true);
 assert.equal(showcase(null,null,'').count,null);
});
