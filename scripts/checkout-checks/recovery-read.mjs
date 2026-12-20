// Private anonymous pipe only. The source process has no restore code.
import {getDatabase} from '@netlify/database';
import {inventory,limit,requireTrue} from './recovery-data.mjs';
import {readFile} from 'node:fs/promises';
import {fstatSync,writeFileSync} from 'node:fs';
let stage=10;
async function capture(){
 const e=process.env;
 requireTrue(e.NETLIFY==='true'&&e.CONTEXT==='production'&&e.BRANCH==='main'&&
  e.SITE_ID==='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'&&e.URL?.replace(/\/$/,'')==='https://nftree.net'&&
  e.COMMIT_REF && e.COMMIT_REF===e.NFTREE_VERIFIED_COMMIT);
 stage=11;
 const {pool}=getDatabase();
 let db;
 try{
  db=await pool.connect();
  stage=12;
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout='5s'");
  await db.query("SET LOCAL lock_timeout='1s'");
  await db.query("SET LOCAL TIME ZONE 'UTC'");
  requireTrue((await db.query('SHOW transaction_read_only')).rows[0].transaction_read_only==='on');
  stage=13;
  const {rows:[p]}=await db.query(await readFile('marketplace/pool-preflight.sql','utf8'));
  requireTrue(p.reviews===null&&p.receipts===null&&p.claims===null&&p.invalid_ids==='0');
  stage=14;
  const data=JSON.stringify(await inventory(db));
  requireTrue(Buffer.byteLength(data)<=limit*3);
  return data;
 }finally{
  try{if(db)await db.query('ROLLBACK')}finally{db?.release(true);await pool.end()}
 }
}
try{
 const fd=Number(process.argv[2]);
 requireTrue(Number.isInteger(fd)&&fd>2&&fstatSync(fd).isFIFO());
 const result=await capture();
 stage=15;
 writeFileSync(fd,result);
}catch{process.exitCode=stage}
