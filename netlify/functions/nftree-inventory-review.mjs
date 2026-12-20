import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { admin, message } from '../../public/marketplace/admin/model.js';
import review from '../../marketplace/admin-review.mjs';

// Stateless proof grants a short-lived read of historical public chain data only.
// No authorization for mutations. Never store wallet proofs or accept a caller's address.
export default async function handler(request) {
  const reply = (status,body) => Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
  const origin = new URL(request.url).origin;
  if (request.method !== 'POST' || request.headers.get('origin') !== origin
    || !['https://nftree.net','https://admin.nftree.net'].includes(origin)
    || request.headers.get('content-type') !== 'application/json') return reply(403,null);
  try {
    const {time,nonce,signature} = await request.json();
    if (!Number.isSafeInteger(time) || Math.abs(Date.now()-time)>90000 ||
        typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) ||
        typeof signature !== 'string' || signature.length>8192) return reply(403,null);
    const proof = new TextEncoder().encode(message(time,nonce,origin));
    if (await isValidPersonalMessageSignature(proof,signature,{address:admin})) return reply(200,review);
  } catch { /* Reject malformed or unsupported signatures. */ }
  return reply(403,null);
}
