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
test('highlight honors verified NFTree tiers independently of saved collector ordering',()=>{
 const items=['Common','Epic','Legendary','mythic','One-of-One','unrecognized'].map((rarity,i)=>({rarity,nftree:true,id:String(i)}));
 const view=()=>showcase({items,warnings:[]},{showcase:['0','1','2']},'2');
 assert.equal(view().highlight.id,'4');
 assert.equal(view().featured[0].id,'0');
 items[4].nftree=false;
 assert.equal(view().highlight.rarity,'Mythic');
 assert.equal(showcase(null,null,'').highlight,null);
});
