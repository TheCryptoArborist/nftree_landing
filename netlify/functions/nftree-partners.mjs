import {offer,issue,inspect,loadEnrollment} from '../../marketplace/enrollment-review.mjs';
import {buyerReview} from '../../marketplace/buyer-review.mjs';
import {nameMessage,nameIssue} from '../../public/marketplace/referral-name.js';
import {poolReaders,capturePool} from '../../marketplace/pool-capture.mjs';
import {canReadLedger,ledgerSnapshot} from '../../marketplace/pool-dashboard.mjs';
import {binding as poolBinding} from '../../marketplace/pool-service.mjs';
import { payoutMessage, projectAdmin, destinations } from '../../public/marketplace/payout-proof.js';
import { catalog, review, saveReview, issueReviewedOrder } from '../../marketplace/checkout.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { SUI_NETWORK, REFERRAL_BPS, suiLinkSeed, validCode, validWallet, proofText } from '../../public/marketplace/protocol.js';

// No runtime flag, browser parameter or environment variable can enable this.
// A future reviewed release must supply independent nonce-only signing clients.
const orderSigners = null;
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
// No persistent challenge, rate-limit writes or order creation for a read-only review.
const reviews=new Map();
function allowReview(ip){
  const now=Date.now();
  for(const [key,v] of reviews)if(v.until<=now)reviews.delete(key);
  const key=hash(ip || 'unknown');
  if(!reviews.has(key) && reviews.size>=2048)return false;
  const bucket=reviews.get(key) || {count:0,until:now+60000};
  reviews.set(key,bucket);
  return ++bucket.count<=12;
}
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
    (SELECT count(*)::text FROM nftree_effective_bindings t
     WHERE t.code=a.code) AS confirmed
    FROM nftree_referral_wallets w JOIN nftree_affiliates a USING(code)
    WHERE w.network=${network} AND w.address=${wallet}`;
  const [binding] = await sql`SELECT w.address AS recipient,t.code,t.expires_at,t.permanent,t.root_wallet
    FROM nftree_effective_bindings t JOIN nftree_referral_wallets w USING(code,network)
    WHERE t.network=${network} AND t.buyer=${wallet}`;
  const members = binding?.permanent && binding.root_wallet === wallet
    ? await sql`SELECT network,buyer FROM nftree_buyer_bindings WHERE root_network=${network}
        AND root_wallet=${wallet} ORDER BY confirmed_at` : [];
  const networks = affiliate ? await sql`SELECT w.network,w.address,
    (SELECT count(*)::text FROM nftree_effective_bindings t WHERE t.code=w.code
      AND t.network=w.network) AS confirmed
    FROM nftree_referral_wallets w WHERE w.code=${affiliate.code} ORDER BY w.network` : [];
  const earnings = affiliate ? await sql`SELECT network,asset,decimals,sum(amount_atomic)::text AS amount_atomic
    FROM nftree_referral_commissions WHERE code=${affiliate.code}
    GROUP BY network,asset,decimals ORDER BY network,asset,decimals` : [];
  return reply({network,commissionBps:REFERRAL_BPS,affiliate:affiliate ?? null,
    binding:binding ?? null,members,networks,earnings});
}

export default async function partners(request, context) {
  const host=new URL(request.url).origin;
  const adminReview=host==='https://admin.nftree.net';
  if ((!adminReview && host!==origin) || request.headers.get('origin')!==host)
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
    if(adminReview || action==='enrollmentConsent' || action==='inspectEnrollment'){
      if(network!==SUI_NETWORK || action!==(adminReview?'inspectEnrollment':'enrollmentConsent') ||
        !allowReview(context?.ip))return fail('Review unavailable.',403);
      try {
        const load=loadEnrollment(()=>getDatabase().pool,client);
        return reply(await (adminReview?inspect:issue)(input,adapter.verify,load));
      } catch {return fail('Consent or referral could not be verified.',403);}
    }
    if (action==='buyer2501'){
      if(network!==SUI_NETWORK || !allowReview(context?.ip))return fail('Review unavailable.',429);
      try {
        return reply(await buyerReview(input,adapter.verify,()=>getDatabase().pool,client,offer));
      } catch {return fail('Unable to verify buyer eligibility.',403);}
    }
    if (action === 'official') return reply({network,offers:await catalog(client),payments:false});
    if (action === 'authorizeOrder' && !orderSigners) return fail('Order authorization disabled.',403);
    const capture=action==='poolConsent'||action==='poolReceipt';
    const readers=capture&&poolReaders();
    if(capture&&(!readers||network!==SUI_NETWORK))return fail('Pool tracking disabled.',403);
    const {sql,pool} = getDatabase();
    if (!await rateLimit(sql,context.ip || 'unknown')) return fail('Please wait a minute before trying again.',429);
    if (action==='nameInfo') {
      if(!validCode(code))return fail('Invalid code.');
      const [row]=await sql`SELECT name FROM nftree_referral_names WHERE code=${code}`;
      return reply({network,name:row?.name??null,code});
    }
    if (action==='resolveName'||action==='checkName'||action==='claimName') {
      const name=input.name;
      if(network!==SUI_NETWORK||nameIssue(name))return fail(nameIssue(name)||'Sui only.');
      const [taken]=await sql`SELECT name,code FROM nftree_referral_names WHERE name_key=${name.toLowerCase()}`;
      if(action==='resolveName') {
        if(!taken||!await resolveLink(sql,network,taken.code))return fail('Unknown referral name.',404);
        return reply({network,...taken});
      }
      if(action==='checkName')return reply({network,name,available:!taken});
      if(taken)return fail('Name taken. Try another.',409);
      if(!validWallet(wallet)||code!==adapter.codeFor(wallet)||await resolveLink(sql,network,code)!==wallet)
        return fail('Register your referral link first.',403);
      const [existing]=await sql`SELECT name FROM nftree_referral_names WHERE code=${code}`;
      if(existing)return fail('This wallet already has a name. Refresh to see it.',409);
      const ticket={name,network,wallet,code,nonce:randomBytes(32).toString('hex'),
        expires:new Date(Date.now()+300000).toISOString()};
      await sql`INSERT INTO nftree_affiliate_challenges(network,nonce,wallet,purpose,code,message,expires_at,review)
        VALUES(${network},${ticket.nonce},${wallet},'claimName',${code},${nameMessage(ticket)},${ticket.expires},${JSON.stringify(ticket)}::jsonb)`;
      return reply(ticket);
    }
    if (action === 'open' || action === 'resolve') {
      if (!validCode(code)) return fail('Invalid referral link.');
      const recipient = await resolveLink(sql,network,code,action === 'open');
      return recipient ? reply({network,recipient}) : fail('Unknown referral link.',404);
    }
    if (!adapter.validWallet(wallet)) return fail('A connected Sui wallet is required.');
    if(capture){
      try{
        const result=await capturePool({db:pool,client,...readers},input);
        return reply({network,wallet,payments:false,...result});
      }catch{return fail('Pool evidence unavailable or inconsistent.',409)}
    }
    if (action === 'payoutChallenge') {
      if (network!==SUI_NETWORK || !(purpose==='payoutStatus' ? wallet===projectAdmin :
          purpose==='payoutProof' && destinations.includes(wallet))) return fail('Use the designated Sui wallet.',403);
      const challenge={wallet,network,purpose,nonce:randomBytes(32).toString('hex'),
        expires:new Date(Date.now()+300000).toISOString()};
      await sql`INSERT INTO nftree_affiliate_challenges(network,nonce,wallet,purpose,message,expires_at)
        VALUES(${network},${challenge.nonce},${wallet},${purpose},${payoutMessage(challenge)},${challenge.expires})`;
      return reply(challenge);
    }
    if (action === 'authorizeOrder') {
      if (network !== SUI_NETWORK || !validCode(nonce) || typeof signature !== 'string' ||
          !signature.length || signature.length>8192 || Object.keys(input).some(k=>
            !['action','network','wallet','nonce','signature'].includes(k)))
        return fail('Invalid authorization request.');
      try {
        const {envelope} = await issueReviewedOrder(pool,client,nonce,signature,
          orderSigners.issuer,orderSigners.verifier,wallet);
        return reply({network,envelope,payments:false});
      } catch {
        return fail('Order unavailable. Request a fresh review before trying again.',409);
      }
    }
    if (action === 'authorizeLink' || action === 'pendingLink') {
      if (!validCode(nonce)) return fail('Invalid request.');
      const [pending] = await sql`SELECT message,review,root_signature FROM nftree_affiliate_challenges
        WHERE nonce=${nonce} AND network=${network} AND purpose='link' AND expires_at>now()`;
      if (!pending) return fail('Wallet link expired. Start again.',409);
      const intent = pending.review;
      if (action === 'pendingLink') {
        if (!pending.root_signature || intent.wallet !== wallet) return fail('Connect the requested second wallet.',409);
        return reply(intent);
      }
      if (intent.root !== wallet || typeof signature !== 'string' || signature.length>8192 ||
          !await adapter.verify(pending.message,signature,wallet)) return fail('Original wallet signature required.',401);
      const [root] = await sql`SELECT buyer FROM nftree_buyer_bindings WHERE network=${network}
        AND buyer=${wallet} AND root_signature IS NULL AND code=${intent.code}`;
      if (!root) return fail('Start from the original bound wallet.',409);
      const [saved] = await sql`UPDATE nftree_affiliate_challenges SET root_signature=${signature}
        WHERE nonce=${nonce} AND root_signature IS NULL AND purpose='link' AND expires_at>now() RETURNING nonce`;
      return saved ? reply({network,nonce}) : fail('Expired or used wallet request.',409);
    }
    if (action === 'challenge') {
      if(purpose==='poolLedger'&&!canReadLedger(wallet))return fail('Select the project admin or Tree Fund account.',403);
      if (!['poolPreview','poolLedger','register','dashboard','bind','link','review'].includes(purpose)) return fail('Invalid purpose.');
      let recipient = null;
      if (purpose === 'bind' || purpose === 'link') {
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
      if (purpose === 'link') {
        if (!validWallet(input.root) || input.root === wallet || input.root === recipient)
          return fail('Choose a different wallet.');
        challenge.root = input.root;
      }
      const message = proofText(challenge);
      const details = ['bind','link'].includes(purpose) ? challenge : challenge.review;
      await sql`INSERT INTO nftree_affiliate_challenges(network,nonce,wallet,purpose,code,message,expires_at,review)
        VALUES(${network},${challenge.nonce},${wallet},${purpose},${code},${message},${challenge.expires},${details ? JSON.stringify(details) : null}::jsonb)`;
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
      RETURNING purpose,code,review,root_signature,expires_at`;
    if (!claim) return fail('Expired or used message. Please sign again.',409);
    if(claim.purpose==='claimName'){
      const ticket=claim.review;
      if(!ticket||ticket.wallet!==wallet||ticket.network!==network||ticket.nonce!==nonce||
         ticket.expires!==new Date(claim.expires_at).toISOString()||ticket.code!==claim.code||
         ticket.code!==adapter.codeFor(wallet)||proof.message!==nameMessage(ticket)||
         await resolveLink(sql,network,ticket.code)!==wallet)return fail('Invalid name request.',403);
      const [saved]=await sql`INSERT INTO nftree_referral_names(name,code)
        VALUES(${ticket.name},${ticket.code}) ON CONFLICT DO NOTHING RETURNING name,code`;
      return saved?reply({network,...saved}):fail('Name or wallet already claimed. Refresh to check.',409);
    }
    if (['poolPreview','poolLedger'].includes(claim.purpose)) {
      const expires=new Date(claim.expires_at).toISOString();
      if(network!==SUI_NETWORK||proof.message!==proofText({network,wallet,nonce,expires,purpose:claim.purpose}))
        return fail('Invalid pool proof.',409);
      if(claim.purpose==='poolLedger'){
        if(!canReadLedger(wallet))return fail('Unauthorized.',403);
        return reply(await ledgerSnapshot(pool,wallet));
      }
      try{
        const binding=await poolBinding(pool,client,wallet);
        return reply({network,wallet,binding,payments:false});
      }catch{return fail('Referral could not be verified. Check your binding under Referrals.',409)}
    }
    if (claim.purpose==='payoutProof' || claim.purpose==='payoutStatus') {
      const expires=new Date(claim.expires_at).toISOString();
      if (proof.message!==payoutMessage({wallet,network,nonce,expires,purpose:claim.purpose}))
        return fail('Incorrect wallet proof.',409);
      if (claim.purpose==='payoutStatus') {
        const records=await sql`SELECT role_id,wallet,max(verified_at) AS verified_at FROM nftree_payout_evidence
          GROUP BY role_id,wallet`;
        return reply({network,records:records.filter(r=>destinations[r.role_id]===r.wallet),payments:false});
      }
      const [saved]=await sql`INSERT INTO nftree_payout_evidence(nonce,wallet,role_id,message,signature,expires_at)
        SELECT ${nonce},${wallet},${destinations.indexOf(wallet)},${proof.message},${signature},${expires}::timestamptz
        WHERE clock_timestamp()<${expires}::timestamptz RETURNING verified_at`;
      return saved ? reply({network,wallet,verifiedAt:saved.verified_at,payments:false}) : fail('Challenge expired.',409);
    }
    if (claim.purpose === 'review') {
      const order = await saveReview(sql,client,wallet,nonce,claim.review);
      return order ? reply({network,order,payments:false}) : fail('Review expired or changed. Refresh the listing.',409);
    }
    if (claim.purpose === 'register') {
      await sql`INSERT INTO nftree_affiliates(wallet,code) VALUES(${wallet},${adapter.codeFor(wallet)})
        ON CONFLICT(wallet) DO NOTHING`;
    } else if (claim.purpose === 'bind' || claim.purpose === 'link') {
      const intent = claim.review;
      if (!intent || intent.purpose !== claim.purpose || intent.wallet !== wallet ||
          intent.code !== claim.code || intent.network !== network || nonce !== intent.nonce ||
          proofText(intent) !== proof.message || intent.recipient !== await resolveLink(sql,network,claim.code))
        return fail('Referral details changed. Please start again.',409);
      const linking = claim.purpose === 'link';
      if (linking && (!claim.root_signature || intent.root === wallet ||
          !await adapter.verify(proof.message,claim.root_signature,intent.root)))
        return fail('Both wallets must approve the same request.',401);
      const [saved] = await sql`INSERT INTO nftree_buyer_bindings
        (network,buyer,root_network,root_wallet,code,recipient,nonce,message,buyer_signature,root_signature)
        VALUES(${network},${wallet},${network},${linking ? intent.root : wallet},${claim.code},
          ${intent.recipient},${nonce},${proof.message},${signature},${linking ? claim.root_signature : null})
        ON CONFLICT(network,buyer) DO NOTHING RETURNING code`;
      if (!saved) return fail('This wallet is already permanently bound. Refresh your dashboard.',409);
    } else if (claim.purpose !== 'dashboard') {
      return fail('Please refresh and sign the current referral terms.',409);
    }
    return await dashboard(sql,network,wallet);
  } catch (error) {
    const dbCode = error?.cause?.code ?? error?.code;
    if (dbCode === 'P0409') return fail('An order is active. Retry after it expires.',409);
    if (dbCode === '23514') return fail('Wallet conflicts with an existing referral.',409);
    if (error?.message === 'Listing unavailable') return fail('This official listing is unavailable.',409);
    console.error('NFTree referral service',error?.name,dbCode);
    return fail('Referral verification is temporarily unavailable. Please retry.',503);
  }
}
