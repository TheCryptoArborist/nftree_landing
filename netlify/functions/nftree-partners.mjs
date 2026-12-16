import { catalog, review, saveReview } from '../../marketplace/checkout.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { SUI_NETWORK, REFERRAL_BPS, suiLinkSeed, validCode, validWallet, proofText } from '../../public/marketplace/protocol.js';

const origin = 'https://nftree.net';
const client = new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL || 'https://fullnode.mainnet.sui.io:443'});
const hash = value => createHash('sha256').update(value).digest('hex');
const adapters = new Map([[SUI_NETWORK, {
  validWallet,
  codeFor: wallet => hash(suiLinkSeed(wallet)),
  verify: (message, signature, address) =>
    isValidPersonalMessageSignature(new TextEncoder().encode(message),signature,{address,client}),
}]]);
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

// A link authenticates the original Sui registration. Resolve the destination
// separately and never substitute a wallet from another network.
async function resolveLink(sql,network,code,countOpen=false) {
  const [row] = countOpen
    ? await sql`UPDATE nftree_affiliates a SET opens=a.opens+1
        FROM nftree_referral_wallets w WHERE a.code=w.code AND w.code=${code}
        AND w.network=${network} RETURNING a.wallet AS anchor,w.address`
    : await sql`SELECT a.wallet AS anchor,w.address FROM nftree_affiliates a
        JOIN nftree_referral_wallets w USING(code)
        WHERE a.code=${code} AND w.network=${network}`;
  if (!row || adapters.get(SUI_NETWORK).codeFor(row.anchor) !== code) return null;
  if (network === SUI_NETWORK && row.anchor !== row.address) return null;
  return row.address;
}

async function dashboard(sql,network,wallet) {
  const [affiliate] = await sql`SELECT a.code,a.registered_at,a.opens::text AS opens,
    (SELECT count(*)::text FROM nftree_attribution t
     WHERE t.code=a.code AND t.expires_at>now()) AS confirmed
    FROM nftree_referral_wallets w JOIN nftree_affiliates a USING(code)
    WHERE w.network=${network} AND w.address=${wallet}`;
  const [binding] = await sql`SELECT w.address AS recipient,t.code,t.expires_at
    FROM nftree_attribution t JOIN nftree_referral_wallets w USING(code,network)
    WHERE t.network=${network} AND t.buyer=${wallet} AND t.expires_at>now()`;
  const networks = affiliate ? await sql`SELECT w.network,w.address,
    (SELECT count(*)::text FROM nftree_attribution t WHERE t.code=w.code
      AND t.network=w.network AND t.expires_at>now()) AS confirmed
    FROM nftree_referral_wallets w WHERE w.code=${affiliate.code} ORDER BY w.network` : [];
  const earnings = affiliate ? await sql`SELECT network,asset,decimals,sum(amount_atomic)::text AS amount_atomic
    FROM nftree_referral_commissions WHERE code=${affiliate.code}
    GROUP BY network,asset,decimals ORDER BY network,asset,decimals` : [];
  return reply({network,commissionBps:REFERRAL_BPS,affiliate:affiliate ?? null,
    binding:binding ?? null,networks,earnings});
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
    const { network = SUI_NETWORK, action, wallet, purpose, code=null, nonce, signature } = input;
    const adapter = adapters.get(network);
    if (!adapter) return fail('Unsupported referral network.');
    if (action === 'official') return reply({network,offers:await catalog(client),payments:false});
    const {sql} = getDatabase();
    if (!await rateLimit(sql,context.ip || 'unknown')) return fail('Please wait a minute before trying again.',429);
    if (action === 'open' || action === 'resolve') {
      if (!validCode(code)) return fail('Invalid referral link.');
      const recipient = await resolveLink(sql,network,code,action === 'open');
      return recipient ? reply({network,recipient}) : fail('Unknown referral link.',404);
    }
    if (!adapter.validWallet(wallet)) return fail('A connected Sui wallet is required.');
    if (action === 'challenge') {
      if (!['register','dashboard','confirm','review'].includes(purpose)) return fail('Invalid purpose.');
      let recipient = null;
      if (purpose === 'confirm') {
        if (!validCode(code)) return fail('Invalid referral link.');
        recipient = await resolveLink(sql,network,code);
        if (!recipient) return fail('Unknown referral link.');
        if (recipient === wallet) return fail('Self-referrals are excluded.');
      } else if (code !== null) return fail('Unexpected referral code.');
      const challenge = {network,wallet,purpose,code,recipient,nonce:randomBytes(32).toString('hex'),
        expires:new Date(Date.now()+300000).toISOString()};
      if (purpose === 'review') {
        if (network !== SUI_NETWORK) return fail('Sui only.');
        challenge.review = await review(client,input.selection);
      }
      const message = proofText(challenge);
      await sql`INSERT INTO nftree_affiliate_challenges(network,nonce,wallet,purpose,code,message,expires_at,review)
        VALUES(${network},${challenge.nonce},${wallet},${purpose},${code},${message},${challenge.expires},${challenge.review ? JSON.stringify(challenge.review) : null}::jsonb)`;
      return reply(challenge);
    }
    if (action !== 'verify' || !validCode(nonce) || typeof signature !== 'string' || signature.length>8192)
      return fail('Invalid proof.');
    const [proof] = await sql`SELECT message FROM nftree_affiliate_challenges
      WHERE network=${network} AND nonce=${nonce} AND wallet=${wallet} AND expires_at>now()`;
    if (!proof) return fail('Expired or used message. Please sign again.',409);
    if (!await adapter.verify(proof.message,signature,wallet))
      return fail('Unable to verify that signature for this wallet.',401);
    // Only the winner of this conditional delete can apply the signed operation.
    const [claim] = await sql`DELETE FROM nftree_affiliate_challenges
      WHERE network=${network} AND nonce=${nonce} AND wallet=${wallet} AND expires_at>now()
      RETURNING purpose,code,review`;
    if (!claim) return fail('Expired or used message. Please sign again.',409);
    if (claim.purpose === 'review') {
      const order = await saveReview(sql,client,wallet,nonce,claim.review);
      return order ? reply({network,order,payments:false}) : fail('Review expired or changed. Refresh the listing.',409);
    }
    if (claim.purpose === 'register') {
      await sql`INSERT INTO nftree_affiliates(wallet,code) VALUES(${wallet},${adapter.codeFor(wallet)})
        ON CONFLICT(wallet) DO NOTHING`;
    } else if (claim.purpose === 'confirm') {
      const [saved] = await sql`INSERT INTO nftree_attribution(network,buyer,code,expires_at)
        SELECT ${network},${wallet},a.code,now()+interval '30 days' FROM nftree_referral_wallets a
        WHERE a.code=${claim.code} AND a.network=${network} AND a.address<>${wallet}
        ON CONFLICT(network,buyer) DO UPDATE SET code=excluded.code,confirmed_at=now(),expires_at=excluded.expires_at
          WHERE nftree_attribution.expires_at<=now() RETURNING code`;
      if (!saved) {
        const [active] = await sql`SELECT code FROM nftree_attribution WHERE network=${network} AND buyer=${wallet} AND expires_at>now()`;
        if (active?.code !== claim.code) return fail('Another referral is active. View your dashboard for its expiry.',409);
      }
    }
    return await dashboard(sql,network,wallet);
  } catch (error) {
    if (error?.message === 'Listing unavailable') return fail('This official listing is unavailable.',409);
    console.error('NFTree referral service',error?.name,error?.code);
    return fail('Referral verification is temporarily unavailable. Please retry.',503);
  }
}
