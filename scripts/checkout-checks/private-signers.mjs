// Loaded only from the disposable, network-denied NFTree.net checkout fixture.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {once} from 'node:events';
import {request} from 'node:https';
import pg from 'pg';
import {signerClients,signerServer} from './marketplace/order-service.mjs';

const dir=process.env.NFTREE_CHECKOUT_FIXTURE;
assert.ok(dir===process.cwd() && /^\/tmp\/nftree-orders-[\w-]+$/.test(dir));
const names=['issuer','verifier'];
const pin=cert=>createHash('sha256').update(new X509Certificate(cert).raw).digest('hex');
const openssl=(...args)=>execFileSync('openssl',args,{stdio:'ignore',timeout:5000});
function identities(role){
  const ca=role+'-ca';
  const opts=['-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-sha256'];
  openssl('req','-x509',...opts,'-days','1','-subj','/CN='+ca,'-keyout',ca+'.key','-out',ca+'.crt',
    '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign');
  const leaf=(usage,serial)=>{
    const name=role+'-'+serial;
    const hostname=role+'.invalid';
    openssl('req','-new',...opts,'-subj','/CN='+name,'-keyout',name+'.key','-out',name+'.csr');
    writeFileSync(name+'.ext','basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage='+usage+
      (usage==='serverAuth'?'\nsubjectAltName=DNS:'+hostname:'')+'\n');
    openssl('x509','-req','-in',name+'.csr','-CA',ca+'.crt','-CAkey',ca+'.key','-days','1',
      '-set_serial',String(serial),'-extfile',name+'.ext','-out',name+'.crt');
    return {ca:readFileSync(ca+'.crt'),key:readFileSync(name+'.key'),cert:readFileSync(name+'.crt')};
  };
  const server=leaf('serverAuth',1),caller=leaf('clientAuth',2),other=leaf('clientAuth',3);
  return {server:{...server,peerPin:pin(caller.cert)},caller:{...caller,peerPin:pin(server.cert)},other};
}
function probe(role,tls,body){
  return new Promise((resolve,reject)=>{
    const req=request({socketPath:dir+'/'+role+'.invalid.sock',servername:role+'.invalid',...tls,
      path:'/v1/authorize',method:'POST',agent:false,rejectUnauthorized:true,minVersion:'TLSv1.3',
      signal:AbortSignal.timeout(5000),headers:{'Content-Length':Buffer.byteLength(body)}},res=>{
      res.resume();
      res.on('error',reject);
      res.on('end',()=>resolve(res.statusCode));
    });
    req.on('error',reject);
    req.end(body);
  });
}

export async function startPair(pool,client,keys){
  assert.equal(globalThis.fixture.config.chainIdentifier,'synthetic-only');
  const servers=[],readers=[],endpoints=[],counts=[0,0];
  async function close(){
    await Promise.all(servers.filter(s=>s.listening).map(s=>new Promise(resolve=>s.close(resolve))));
    await Promise.all(readers.map(reader=>reader.end()));
  }
  try{
    for(const [i,role] of names.entries()){
      const user='fixture_'+role;
      await pool.query(`CREATE ROLE ${user} LOGIN NOSUPERUSER NOINHERIT;
        GRANT USAGE ON SCHEMA public TO ${user};
        GRANT SELECT ON nftree_primary_reviews,nftree_primary_orders,nftree_payout_evidence,
          nftree_effective_bindings,nftree_referral_wallets,nftree_affiliates,nftree_buyer_bindings TO ${user};
        ALTER ROLE ${user} SET default_transaction_read_only=on`);
      const reader=new pg.Pool({host:dir,user,database:'postgres',port:5432,ssl:false,max:2,
        statement_timeout:5000,connectionTimeoutMillis:5000});
      readers.push(reader);
      const {rows}=await reader.query(`SELECT current_user AS who, inet_server_addr() AS ip,
        current_setting('transaction_read_only') AS ro,
        has_table_privilege(current_user,'nftree_primary_orders','INSERT,UPDATE,DELETE') AS writes`);
      assert.deepEqual(rows,[{who:user,ip:null,ro:'on',writes:false}]);
      await assert.rejects(reader.query('DELETE FROM nftree_primary_orders WHERE false'),
        err=>['25006','42501'].includes(err.code));
      const {server,caller,other}=identities(role);
      const service=signerServer(server,{role,pool:reader,client,sign:async bytes=>{
        counts[i]++;
        return keys[i].sign(bytes);
      }});
      servers.push(service);
      service.listen(dir+'/'+role+'.invalid.sock');
      await once(service,'listening');
      endpoints.push({url:'https://'+role+'.invalid/v1/authorize',tls:caller});
      const n='a'.repeat(64);
      await assert.rejects(probe(role,{ca:caller.ca},n),err=>
        /CERTIFICATE_REQUIRED|ECONNRESET/.test(err.code));
      assert.equal(await probe(role,other,n),403);
      assert.equal(await probe(role,caller,'wrong length'),403);
      assert.equal(await probe(role,caller,'z'.repeat(64)),409);
      assert.equal(await probe(role,caller,n),409);
    }
    assert.notEqual(endpoints[0].tls.peerPin,endpoints[1].tls.peerPin);
    assert.notEqual(pin(endpoints[0].tls.cert),pin(endpoints[1].tls.cert));
    const clients=signerClients(...endpoints),offline={};
    for(const [i,role] of names.entries()){
      const bad=endpoints.map((e,j)=>i===j?{...e,tls:{...e.tls,peerPin:'0'.repeat(64)}}:e);
      await assert.rejects(signerClients(...bad)[role]('a'.repeat(64)),/Unexpected signer/);
      const missing=endpoints.map((e,j)=>i===j?{...e,url:'https://missing.invalid/v1/authorize'}:e);
      offline[role]=signerClients(...missing)[role];
      await assert.rejects(offline[role]('a'.repeat(64)),{code:'ENOENT'});
    }
    assert.deepEqual(counts,[0,0]);
    console.log('AUTH PASS private TLS, two restricted readers, certificate pins and offline signers');
    return {clients,close,counts,offline};
  }catch(error){await close();throw error}
}
