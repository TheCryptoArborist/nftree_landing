// Private service factory. Run once per independent trust boundary.
// No listener, network request, signing key or credentials at import time.
import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { createServer, request } from 'node:https';
import { createHash } from 'node:crypto';
import { Ed25519PublicKey } from '@mysten/sui/keypairs/ed25519';
import { authorizedBytes, signerKey } from './checkout.mjs';
import { validCode } from '../public/marketplace/protocol.js';
import { payoutMessage, destinations } from '../public/marketplace/payout-proof.js';

function peer(socket,pin) {
  const raw=socket.getPeerCertificate()?.raw;
  return socket.authorized && raw && validCode(pin) &&
    createHash('sha256').update(raw).digest('hex')===pin;
}

async function verifyDestinations(db,client) {
  const {rows}=await db.query(`SELECT DISTINCT ON (role_id) * FROM nftree_payout_evidence
    ORDER BY role_id,verified_at DESC`);
  if (rows.length!==4) throw Error('Missing payout proof');
  for (const [i,row] of rows.entries()) {
    const message=payoutMessage({wallet:destinations[i],purpose:'payoutProof',network:'sui:mainnet',
      nonce:row.nonce,expires:new Date(row.expires_at).toISOString()});
    if (row.role_id!==i || row.wallet!==destinations[i] || row.message!==message ||
        !(new Date(row.verified_at)<new Date(row.expires_at)) ||
        !await isValidPersonalMessageSignature(new TextEncoder().encode(message),row.signature,{address:row.wallet,client}))
      throw Error('Unverified payout destination');
  }
}

// sign is a private HSM adapter for one raw Ed25519 key. The other role
// must run with independent database, RPC and key access credentials.
export function createOrderSigner({role,pool,client,sign}) {
  const key=signerKey(role);
  if (!validCode(key) || typeof sign!=='function')
    throw Error('Signer disabled');
  const verifier=new Ed25519PublicKey(Buffer.from(key,'hex'));
  return async nonce=>{
    if (!validCode(nonce)) throw Error('Invalid nonce');
    await verifyDestinations(pool,client);
    const payload=await authorizedBytes(pool,client,nonce);
    const signature=await sign(payload);
    if (!(signature instanceof Uint8Array) || signature.length!==64 ||
        !await verifier.verify(payload,signature)) throw Error('Wrong signing key');
    return signature;
  };
}

function secure(tls) {
  if (!tls?.cert || !tls.key || !tls.ca || !validCode(tls.peerPin)) throw Error('Missing private transport');
  return {key:tls.key,cert:tls.cert,ca:tls.ca,minVersion:'TLSv1.3',rejectUnauthorized:true};
}

export function signerServer(tls,options) {
  const issue=createOrderSigner(options);
  return createServer({...secure(tls),requestCert:true,requestTimeout:8000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if (req.method!=='POST' || req.url!=='/v1/authorize' || !peer(req.socket,tls.peerPin) ||
        req.headers['content-length']!=='64' || req.headers['transfer-encoding']) {
      res.writeHead(403).end(); return;
    }
    try {
      let nonce='';
      for await (const chunk of req) nonce+=chunk.toString('latin1');
      const signature=await issue(nonce);
      res.end(Buffer.from(signature).toString('hex'));
    } catch { res.writeHead(409).end(); }
  });
}

function remote({url,tls}) {
  const endpoint=new URL(url), config=secure(tls);
  if (endpoint.protocol!=='https:' || endpoint.pathname!=='/v1/authorize' ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw Error('Invalid endpoint');
  return nonce=>new Promise((resolve,reject)=>{
    if (!validCode(nonce)) return reject(Error('Invalid nonce'));
    const req=request(endpoint,{...config,agent:false,method:'POST',signal:AbortSignal.timeout(12000),
      headers:{'Content-Length':'64','Content-Type':'text/plain'}},res=>{
      let hex='';
      res.on('error',reject);
      res.on('data',chunk=>{
        hex+=chunk.toString('latin1');
        if (hex.length>128) req.destroy(Error('Invalid signer response'));
      });
      res.on('end',()=>res.statusCode===200 && /^[0-9a-f]{128}$/.test(hex)
        ? resolve(Buffer.from(hex,'hex')) : reject(Error('Order unavailable')));
    });
    req.on('error',reject);
    req.on('socket',socket=>socket.once('secureConnect',()=>{
      if (!peer(socket,tls.peerPin)) return req.destroy(Error('Unexpected signer'));
      req.end(nonce);
    }));
  });
}
export function signerClients(first,second) {
  if (new URL(first.url).origin===new URL(second.url).origin || first.tls.peerPin===second.tls.peerPin)
    throw Error('Independent endpoints required');
  return {issuer:remote(first),verifier:remote(second)};
}
