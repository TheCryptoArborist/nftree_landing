import { allocation, payouts, poolPrice } from './allocation.js';
import { SUI_NETWORK, validCode, validWallet, suiLinkSeed } from './protocol.js?v=3';

const integer = value => typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value)
  && BigInt(value) < 2n ** 64n;
const invalid = () => { throw Error('Refresh the listing and verify again.'); };

export function selection({listing,revision,id,fixed,price}) {
  if (!validWallet(listing) || !validWallet(id) || listing === id || !integer(revision)
      || typeof fixed !== 'boolean' || (fixed && price !== poolPrice)) invalid();
  allocation(price,false);
  return {listing,revision,id,fixed,price};
}

export function catalogRows(response) {
  if (response.network !== SUI_NETWORK || response.payments !== false || !Array.isArray(response.offers)) invalid();
  const ids = new Set(), listings = new Set();
  for (const offer of response.offers) {
    const {listing,id} = selection(offer);
    if (ids.has(id) || listings.has(listing) || !/^\d+$/.test(String(offer.number))) invalid();
    ids.add(id);
    listings.add(listing);
  }
  return response.offers;
}

function matches(item,record) {
  return Object.entries(selection(item)).every(([k,v])=>record[k]===v);
}

export function checkChallenge(item,buyer,challenge) {
  const end = Date.parse(challenge.expires);
  if (!validWallet(buyer) || challenge.wallet !== buyer || challenge.network !== SUI_NETWORK ||
      challenge.purpose !== 'review' || !validCode(challenge.nonce) ||
      !validWallet(challenge.review.market) || !matches(item,challenge.review) ||
      !Number.isFinite(end) || end <= Date.now() || end > Date.now()+310000) invalid();
}

export async function checkReview(item,buyer,challenge,response) {
  checkChallenge(item,buyer,challenge);
  const q = response.order;
  if (response.network !== SUI_NETWORK || response.payments !== false || q.nonce !== challenge.nonce ||
      q.buyer !== buyer || q.market !== challenge.review.market || !matches(item,q) ||
      q.generation !== challenge.review.generation || !Number.isSafeInteger(q.expires) ||
      q.expires > Date.now()+120000 || q.recipient === buyer) invalid();
  const expected = payouts(item.price,q.recipient);
  if (!Array.isArray(q.legs) || expected.length !== q.legs.length ||
      expected.some(({leg,address,amount},i)=>{
        const actual = q.legs[i];
        return actual.leg !== leg || actual.address !== address || actual.amount !== amount;
      })) invalid();
  if (q.recipient === null) {
    if (q.code !== null || q.until !== null || q.permanent === true) invalid();
  } else {
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(suiLinkSeed(q.recipient)));
    const code = Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    if (code !== q.code || (q.permanent === true ? q.until !== null : !(Date.parse(q.until) >= q.expires))) invalid();
  }
  if (q.expires <= Date.now()) invalid();
  return q;
}
