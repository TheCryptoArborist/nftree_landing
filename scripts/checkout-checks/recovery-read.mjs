// Private anonymous memory file only. The source process has no restore code.
import {getDatabase} from '@netlify/database';
import {inventory,limit,requireTrue} from './recovery-data.mjs';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fstatSync,writeFileSync,readlinkSync} from 'node:fs';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
async function capture(){
 const e=process.env;
 requireTrue(e.NETLIFY==='true'&&e.CONTEXT==='production'&&e.BRANCH==='main'&&
  e.SITE_ID==='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'&&e.URL?.replace(/\/$/,'')==='https://nftree.net'&&
  e.COMMIT_REF===git('rev-parse','HEAD')&&git('log','-1','--format=%s')==='Verify NFTree logical recovery without activation'&&
  git('rev-parse','HEAD:netlify/database/migrations')==='257bb046e053dbfcc60556f4e10cff8b8f79595b'&&
  git('rev-parse','HEAD:marketplace')==='5986ed4a2191faa1d029fba580c22661f9421d00');
 const {pool}=getDatabase();
 let db;
 try{
  db=await pool.connect();
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  await db.query("SET LOCAL statement_timeout='5s'");
  await db.query("SET LOCAL lock_timeout='1s'");
  await db.query("SET LOCAL TIME ZONE 'UTC'");
  requireTrue((await db.query('SHOW transaction_read_only')).rows[0].transaction_read_only==='on');
  const {rows:[p]}=await db.query(await readFile('marketplace/pool-preflight.sql','utf8'));
  requireTrue(p.reviews===null&&p.receipts===null&&p.claims===null&&p.invalid_ids==='0');
  const data=JSON.stringify(await inventory(db));
  requireTrue(Buffer.byteLength(data)<=limit*3);
  return data;
 }finally{
  try{if(db)await db.query('ROLLBACK')}finally{db?.release(true);await pool.end()}
 }
}
try{
 const fd=Number(process.argv[2]);
 requireTrue(Number.isInteger(fd)&&fd>2&&fstatSync(fd).size===0&&
  readlinkSync('/proc/self/fd/'+fd).startsWith('/memfd:nftree-recovery '));
 const result=await capture();
 writeFileSync(fd,result);
}catch{process.exitCode=1}
