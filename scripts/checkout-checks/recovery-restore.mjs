// Runs under seccomp, without production connection settings. No network sockets.
import pg from 'pg';
import {readFile,readdir} from 'node:fs/promises';
import {inventory,tables,limit,requireTrue} from './recovery-data.mjs';
let stage=20;
async function restore(){
 const dir=process.cwd();
 requireTrue(/^\/tmp\/nftree-orders-[\w-]+$/.test(dir)&&process.env.NFTREE_CHECKOUT_FIXTURE===dir&&
  !process.env.NETLIFY_DB_URL&&!process.env.DATABASE_URL);
 const chunks=[];
 let bytes=0;
 for await(const chunk of process.stdin){bytes+=chunk.length;requireTrue(bytes<=limit*3);chunks.push(chunk)}
 stage=21;
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 requireTrue(data.length===tables.length);
 stage=22;
 const db=new pg.Client({host:dir,user:'fixture',database:'postgres',port:5432,ssl:false,
  connectionTimeoutMillis:4000,statement_timeout:12000});
 await db.connect();
 try{
  const {rows:[local]}=await db.query("SELECT inet_server_addr() IS NULL AS local_only,current_setting('data_directory') AS dir");
  requireTrue(local.local_only&&local.dir===dir+'/data');
  await db.query("SET TIME ZONE 'UTC'");
  stage=23;
  const path='netlify/database/migrations/';
  const files=(await readdir(path)).filter(f=>f.endsWith('.sql')).sort();
  requireTrue(files.length===6);
  for(const f of files)await db.query(await readFile(path+f,'utf8'));
  const empty=await inventory(db);
  await db.query('BEGIN');
  for(const [i,table] of tables.entries()){
   stage=30+i;
   const item=data[i];
   requireTrue(item.table===table&&empty[i].count===0&&empty[i].columns===item.columns);
   // Suppress only application side effects during replay. FK and unique checks stay on.
   await db.query('ALTER TABLE public.'+table+' DISABLE TRIGGER USER');
   const r=await db.query(`INSERT INTO public.${table} SELECT * FROM jsonb_populate_recordset(NULL::public.${table},$1::jsonb)`,[item.payload]);
   requireTrue(r.rowCount===item.count);
   await db.query('ALTER TABLE public.'+table+' ENABLE TRIGGER USER');
  }
  stage=40;
  await db.query('COMMIT');
  const match=async()=>requireTrue(JSON.stringify(await inventory(db))===JSON.stringify(data));
  await match();
  const sql=async name=>(await db.query(await readFile('marketplace/pool-'+name+'.sql','utf8'))).rows?.[0];
  stage=41;
  const before=await sql('preflight');
  await sql('ledger');
  const after=await sql('postflight');
  requireTrue(after.mismatches==='0'&&after.enabled_triggers==='10'&&after.receipts==='0'&&
   after.reviews==='0'&&after.claims===before.selected_sales);
  await match();
  stage=42;
  await sql('rollback');
  const end=await sql('preflight');
  requireTrue(end.reviews===null&&end.receipts===null&&end.claims===null&&end.conflicting_triggers==='0');
  await match();
 }finally{await db.end()}
}
try{await restore();console.log('RECOVERY_OK')}catch{process.exitCode=stage}
