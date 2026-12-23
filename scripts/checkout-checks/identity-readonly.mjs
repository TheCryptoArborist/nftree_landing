// Operator-only offline-from-deploy diagnostic. Supply one password via private stdin.
// No HTTP handler, no discovery, no default database variables, no credential creation.
import pg from 'pg';
import {checkedPool,verifyAccess} from '../../marketplace/r2a-connections.mjs';
import {readFileSync} from 'node:fs';
async function check(){
 const [role,host,database,portArg]=process.argv.slice(2);
 if(!['gateway','worker','report'].includes(role)||process.stdin.isTTY||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||
    Object.keys(process.env).some(k=>/^(PG|NETLIFY|R2A_|DATABASE_URL)/.test(k)))throw Error();
 const fixture=host==='127.0.0.1'&&Number(portArg)>=1024&&Number(portArg)<=65535;
 if(!fixture&&(portArg!==undefined||!/^[a-z0-9.-]+[.][a-z]{2,}$/.test(host)))throw Error();
 if(!database||!/^[a-zA-Z0-9_-]+$/.test(database))throw Error();
 const password=readFileSync(0,'utf8').replace(/\r?\n$/,'');
 if(password.length<24||/[\x00\r\n]/.test(password))throw Error();
 const user='nftree_r2_'+role+'_login';
 const raw=new pg.Pool({host,user,password,database,port:fixture?Number(portArg):5432,
  ssl:{rejectUnauthorized:true},max:1,connectionTimeoutMillis:5000,
  statement_timeout:8000,idle_in_transaction_session_timeout:15000,
  options:'-c search_path=pg_catalog,public,pg_temp'});
 raw.on('error',()=>{process.exitCode=1});
 try{
  await verifyAccess(checkedPool(raw,role,user,database));
 }finally{await raw.end()}
 if(process.exitCode)throw Error();
 console.log(role+' read-only check passed');
}
check().catch(()=>{console.error('Database check held');process.exitCode=1});
