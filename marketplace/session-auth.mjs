import {randomBytes,createHash} from 'node:crypto';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {validCode,validWallet} from '../public/marketplace/protocol.js';

const hash=x=>createHash('sha256').update(x).digest('hex');
const fresh=()=>randomBytes(32).toString('hex');
const check=x=>{if(!x)throw Error('Fresh wallet proof required')};
const name='__Host-nftree-review';
const cookie=(token,seconds)=>name+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+seconds;
function token(req){
 const fields=(req.headers.get('cookie')||'').split(/; */).filter(x=>x.startsWith(name+'='));
 const value=fields[0]?.slice(name.length+1);
 check(fields.length===1&&validCode(value));
 return hash(value);
}
const message=r=>[
 'NFTree.net | Wallet sign-in | Sui mainnet',
 'Origin https://nftree.net','Wallet '+r.buyer,
 'Sign in for five minutes. No purchase, transfer or payout approval.',
 'Nonce '+r.nonce,'Expires '+r.expires.toISOString()
].join('\n');
export async function authenticate(pool,req){
 const {rows:[r]}=await pool.query(`UPDATE nftree_referral_sessions SET requests=requests+1
 WHERE token_hash=$1 AND buyer=$2 AND expires>clock_timestamp() AND requests<20 RETURNING buyer,expires`,[token(req),req.headers.get("x-nftree-wallet")]);
 check(r);
 return {buyer:r.buyer,expires:+r.expires,network:'sui:mainnet'};
}
// Recheck the exact session after asynchronous dependencies without counting another request.
export async function sessionCurrent(pool,req,session){
 check(req.headers.get('x-nftree-wallet')===session.buyer);
 const {rows}=await pool.query(`SELECT expires FROM public.nftree_referral_sessions
 WHERE token_hash=$1 AND buyer=$2 AND expires>clock_timestamp()`,[token(req),session.buyer]);
 return rows.length===1&&+rows[0].expires===session.expires;
}
// Called inside a transaction after the common origin and rate checks.
export async function walletAuth(db,req,client,body){
 const headers={'Cache-Control':'private, no-store'};
 const reply=(value,data,ttl)=>Response.json(data,{headers:{...headers,'Set-Cookie':cookie(value,ttl)}});
 if(body.action==='logout'){
  check(Object.keys(body).length===1);
  if((req.headers.get('cookie')||'').includes(name+'=')){
   const old=token(req);
   await db.query('DELETE FROM nftree_referral_sessions WHERE token_hash=$1',[old]);
   await db.query('DELETE FROM nftree_login_challenges WHERE ticket=$1',[old]);
  }
  return reply('',{signedOut:true},0);
 }
 if(body.action==='challenge'){
  check(Object.keys(body).length===2&&validWallet(body.buyer)&&BigInt(body.buyer)>0n);
  const ticket=fresh();
  if((req.headers.get('cookie')||'').includes(name+'=')){
   const old=token(req);
   await db.query('DELETE FROM nftree_referral_sessions WHERE token_hash=$1',[old]);
   await db.query('DELETE FROM nftree_login_challenges WHERE ticket=$1',[old]);
  }
  const {rows:[r]}=await db.query(`INSERT INTO nftree_login_challenges(ticket,buyer,nonce,expires)
   VALUES($1,$2,$3,clock_timestamp()+interval '90 seconds') RETURNING *`,[hash(ticket),body.buyer,fresh()]);
  return reply(ticket,{message:message(r),nonce:r.nonce,expires:r.expires},90);
 }
 check(body.action==='verify'&&Object.keys(body).length===3&&validCode(body.nonce)&&
  typeof body.proof==='string'&&body.proof.length<=8192);
 const {rows:[r]}=await db.query(`DELETE FROM nftree_login_challenges WHERE ticket=$1 AND nonce=$2
  AND expires>clock_timestamp() RETURNING *`,[token(req),body.nonce]);
 check(r&&await isValidPersonalMessageSignature(new TextEncoder().encode(message(r)),body.proof,{address:r.buyer,client}));
 check(+r.expires>Date.now());
 const value=fresh();
 const {rows:[session]}=await db.query(`INSERT INTO nftree_referral_sessions(token_hash,buyer,expires)
  VALUES($1,$2,clock_timestamp()+interval '5 minutes') RETURNING buyer,expires`,[hash(value),r.buyer]);
 return reply(value,session,300);
}
