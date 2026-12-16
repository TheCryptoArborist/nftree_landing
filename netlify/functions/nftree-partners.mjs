import { createHash, randomBytes } from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { validCode, validWallet, proofText } from '../../public/marketplace/protocol.js';

const origin = 'https://nftree.net';
const client = new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL || 'https://fullnode.mainnet.sui.io:443'});
const hash = value => createHash('sha256').update(value).digest('hex');
const codeFor = wallet => hash('nftree.net/mainnet/affiliate/v1/'+wallet);
const reply = (data,status=200) => Response.json(data,{status,headers:{
  'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
}});
const fail = (error,status=400) => reply({error},status);

async function rateLimit(sql, ip) {
  const bucket = hash(Math.floor(Date.now()/60000)+'/'+ip);
  const rows = await sql`WITH expired AS (
    DELETE FROM nftree_affiliate_challenges WHERE expires_at <= now()
  ), old_limits AS (
    DELETE FROM nftree_affiliate_limits WHERE expires_at <= now()
  )
  INSERT INTO nftree_affiliate_limits(bucket,hits,expires_at)
  VALUES (${bucket},1,now()+interval '2 minutes')
  ON CONFLICT(bucket) DO UPDATE SET hits=nftree_affiliate_limits.hits+1
    WHERE nftree_affiliate_limits.hits<60 RETURNING hits`;
  return rows.length > 0;
}

async function dashboard(sql,wallet) {
  const [affiliate] = await sql`SELECT a.code,a.registered_at,a.opens::text AS opens,
    (SELECT count(*)::text FROM nftree_attribution t
     WHERE t.code=a.code AND t.expires_at>now()) AS confirmed
    FROM nftree_affiliates a WHERE wallet=${wallet}`;
  const [binding] = await sql`SELECT a.wallet AS recipient,t.code,t.expires_at
    FROM nftree_attribution t JOIN nftree_affiliates a USING(code)
    WHERE t.buyer=${wallet} AND t.expires_at>now()`;
  return reply({affiliate:affiliate ?? null, binding:binding ?? null});
}

export default async function partners(request, context) {
  if (new URL(request.url).origin !== origin || request.headers.get('origin') !== origin)
    return fail('Use NFTree.net to manage referrals.',403);
  if (request.method !== 'POST' || !request.headers.get('content-type')?.startsWith('application/json'))
    return fail('Use a JSON POST request.',405);
  if (Number(request.headers.get('content-length')) > 12000) return fail('Request too large.',413);
  try {
    const raw = await request.text();
    if (raw.length>12000) return fail('Request too large.',413);
    const input = JSON.parse(raw);
    const { action, wallet, purpose, code=null, nonce, signature } = input;
    const {sql} = getDatabase();
    if (!await rateLimit(sql,context.ip || 'unknown')) return fail('Please wait a minute before trying again.',429);
    if (action === 'open' || action === 'resolve') {
      if (!validCode(code)) return fail('Invalid referral link.');
      const [match] = action === 'open'
        ? await sql`UPDATE nftree_affiliates SET opens=opens+1 WHERE code=${code} RETURNING wallet`
        : await sql`SELECT wallet FROM nftree_affiliates WHERE code=${code}`;
      return match && codeFor(match.wallet) === code ? reply({recipient:match.wallet}) : fail('Unknown referral link.',404);
    }
    if (!validWallet(wallet)) return fail('A connected Sui wallet is required.');
    if (action === 'challenge') {
      if (!['register','dashboard','confirm'].includes(purpose)) return fail('Invalid purpose.');
      let recipient = null;
      if (purpose === 'confirm') {
        if (!validCode(code)) return fail('Invalid referral link.');
        const [row] = await sql`SELECT wallet FROM nftree_affiliates WHERE code=${code}`;
        if (!row || codeFor(row.wallet)!==code) return fail('Unknown referral link.');
        if (row.wallet === wallet) return fail('Self-referrals are excluded.');
        recipient = row.wallet;
      } else if (code !== null) return fail('Unexpected referral code.');
      const challenge = {wallet,purpose,code,recipient,nonce:randomBytes(32).toString('hex'),
        expires:new Date(Date.now()+300000).toISOString()};
      const message = proofText(challenge);
      await sql`INSERT INTO nftree_affiliate_challenges(nonce,wallet,purpose,code,message,expires_at)
        VALUES(${challenge.nonce},${wallet},${purpose},${code},${message},${challenge.expires})`;
      return reply(challenge);
    }
    if (action !== 'verify' || !validCode(nonce) || typeof signature !== 'string' || signature.length>8192)
      return fail('Invalid proof.');
    const [proof] = await sql`SELECT message FROM nftree_affiliate_challenges
      WHERE nonce=${nonce} AND wallet=${wallet} AND expires_at>now()`;
    if (!proof) return fail('Expired or used message. Please sign again.',409);
    if (!await isValidPersonalMessageSignature(new TextEncoder().encode(proof.message),signature,{address:wallet,client}))
      return fail('Unable to verify that signature for this wallet.',401);
    // Only the winner of this conditional delete can apply the signed operation.
    const [claim] = await sql`DELETE FROM nftree_affiliate_challenges
      WHERE nonce=${nonce} AND wallet=${wallet} AND expires_at>now()
      RETURNING purpose,code`;
    if (!claim) return fail('Expired or used message. Please sign again.',409);
    if (claim.purpose === 'register') {
      await sql`INSERT INTO nftree_affiliates(wallet,code) VALUES(${wallet},${codeFor(wallet)})
        ON CONFLICT(wallet) DO NOTHING`;
    } else if (claim.purpose === 'confirm') {
      const [saved] = await sql`INSERT INTO nftree_attribution(buyer,code,expires_at)
        SELECT ${wallet},a.code,now()+interval '30 days' FROM nftree_affiliates a
        WHERE a.code=${claim.code} AND a.wallet<>${wallet}
        ON CONFLICT(buyer) DO UPDATE SET code=excluded.code,confirmed_at=now(),expires_at=excluded.expires_at
          WHERE nftree_attribution.expires_at<=now() RETURNING code`;
      if (!saved) {
        const [active] = await sql`SELECT code FROM nftree_attribution WHERE buyer=${wallet} AND expires_at>now()`;
        if (active?.code !== claim.code) return fail('Another referral is active. View your dashboard for its expiry.',409);
      }
    }
    return await dashboard(sql,wallet);
  } catch (error) {
    console.error('NFTree referral service',error?.name,error?.code);
    return fail('Referral verification is temporarily unavailable. Please retry.',503);
  }
}
