// Run with a disposable PGlite database. Never reads deployment credentials.
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const dir=new URL('../netlify/database/migrations/',import.meta.url);
const read=name=>readFileSync(new URL(name,dir),'utf8');
const rows=async sql=>(await db.query(sql)).rows;
const purge=async()=> (await rows('select public.tree_purge_departed_members() as n'))[0].n;
try {
  for(const f of readdirSync(dir).sort().filter(f=>/^2026121[12].*sql$/.test(f))) await db.exec(read(f));
  await db.exec(`
    insert into tree_members(owner,nickname) select '0x'||repeat(x,64), 'User'||x from unnest(array['a','b','c','d','e']) x;
    insert into nftree_collector_profiles(owner,profile) select owner,'{}' from tree_members;
    create table protected_history as select owner,42 as score,7 as tournament_id from tree_members;
    update tree_members set nickname=null where nickname='Usera';
  `);
  const preserved=()=>rows('select * from protected_history join nftree_collector_profiles using(owner) cross join tree_registration_count order by owner');
  const original=await preserved();
  await db.exec(read('20261227014000_community_retention.sql'));
  const departed=()=>rows('select left_at::text as stamp from tree_members where nickname is null order by owner');
  const legacy=await departed();
  assert.ok(legacy[0].stamp);
  assert.equal(await purge(),0);
  await db.exec("update tree_members set nickname=null where nickname is null");
  assert.deepEqual(await departed(),legacy);
  await db.exec("update tree_members set nickname=null where nickname in ('Userb','Userc','Userd')");
  assert.equal((await departed()).length,4);
  assert.equal(await purge(),0);
  // Age fixtures only in this isolated test database.
  await db.exec(`
    alter table tree_members disable trigger tree_members_departure;
    update tree_members set left_at=now()-interval '721 hours' where owner in ('0x'||repeat('b',64),'0x'||repeat('c',64));
    update tree_members set left_at=now()-interval '719 hours' where owner='0x'||repeat('d',64);
    alter table tree_members enable trigger tree_members_departure;
    update tree_members set nickname='Returned' where owner='0x'||repeat('c',64);
    create table unsafe_dependency(owner text references tree_members(owner) on delete cascade);
  `);
  await assert.rejects(purge,/Review Community delete dependencies/);
  await db.exec('drop table unsafe_dependency');
  assert.equal(await purge(),1);
  assert.equal(await purge(),0);
  assert.deepEqual(await rows('select right(owner,1) w,left_at is null active from tree_members order by owner'),
    [{w:'a',active:false},{w:'c',active:true},{w:'d',active:false},{w:'e',active:true}]);
  assert.deepEqual(await preserved(),original);
  await db.exec("update tree_members set nickname=null where nickname='Returned'");
  assert.equal(await purge(),0);
  await db.exec("insert into tree_members(owner,nickname) values('0x'||repeat('b',64),'Fresh')");
  assert.deepEqual(await rows("select join_order,revision from tree_members where nickname='Fresh'"),[{join_order:6,revision:1}]);
  console.log('PASS legacy, leave, 719/721 hours, rejoin, new departure, dependencies, history, counter, repeat');
} finally {await db.close()}
