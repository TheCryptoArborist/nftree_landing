// Private operator check only. No HTTP handler, build hook or migration.
import {readFile} from 'node:fs/promises';
export async function inspectRelease2(pool){
 const sql=await readFile(new URL('../../marketplace/release2-preflight.sql',import.meta.url),'utf8');
 const db=await pool.connect();
 try{
  await db.query('BEGIN READ ONLY');
  await db.query("SET LOCAL statement_timeout='8s'; SET LOCAL lock_timeout='1s'; SET LOCAL search_path=pg_catalog,public");
  const {rows}=await db.query(sql);
  if(rows.length!==1 || rows[0].read_only!==true) throw Error('Preflight incomplete');
  return Object.entries(rows[0]).filter(([,v])=>v!==true).map(([k])=>k);
 }finally{
  try{await db.query('ROLLBACK')}finally{db.release(true)}
 }
}
export async function productionRead(){
 const e=process.env;
 if(e.SITE_ID!=='4d62f7a3-d5c0-4808-a01e-d00b6e232d88'||e.CONTEXT!=='production'||
    e.URL?.replace(/\/$/,'')!=='https://nftree.net'||e.NETLIFY!=='true'||e.BRANCH!=='main')
  throw Error('Requires the NFTree.net production environment');
 const {getDatabase}=await import('@netlify/database');
 const {pool}=getDatabase();
 try{return await inspectRelease2(pool)}finally{await pool.end()}
}
