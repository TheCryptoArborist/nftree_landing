// Server only. No default signer, credentials or public route.
import {previewPolicy} from '../public/marketplace/preview-release.js';
import {prepareTerms} from './shop-policy.mjs';
import {encodeTerms,reviewQuote} from './shop-terms.mjs';
import {validCode,validWallet} from '../public/marketplace/protocol.js';
import {toHex} from '@mysten/sui/utils';

const origin='https://nftree.net';
const chain='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
const headers={'Cache-Control':'private, no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
const requireOK=value=>{if(!value)throw Error('Unavailable')};
const address=x=>validWallet(x)&&BigInt(x)>0n;

// authenticate and limit are server-side. Never take the buyer, state, price,
// permanent membership or recipient from the request body.
export function quoteService({pool,client,authenticate,revalidate,limit,snapshot,sign,pins,saveQuote}){
 const release=previewPolicy(pins);
 requireOK(release.packageId);
 const publicKey=Uint8Array.from(pins.publicKey);
 const {generation,packageId,marketVersion,listingVersion}=pins;
 requireOK(publicKey.length===32&&address(packageId)&&typeof generation==='string'&&
   /^[1-9]\d*$/.test(generation)&&[listingVersion,marketVersion].every(x=>typeof x==='string'&&/^[1-9]\d*$/.test(x)));
 return async request=>{
  try{
   requireOK(request.method==='POST'&&request.url===origin+'/.netlify/functions/nftree-quote'&&
     request.headers.get('origin')===origin&&request.headers.get('content-type')==='application/json');
   requireOK(await limit(request)===true);
   const session=await authenticate(request);
   requireOK(session?.network==='sui:mainnet'&&address(session.buyer)&&session.expires>Date.now());
   const {buyer}=session;
   const raw=await request.text();
   requireOK(raw.length<=128);
   const {invite}=JSON.parse(raw);
   requireOK((invite===null||validCode(invite))&&raw===JSON.stringify({invite}));
   const read=async (wallet,checkpoint)=>{
    const s=await snapshot(wallet,checkpoint);
    requireOK(s.buyer===wallet&&s.chain===chain&&Number.isSafeInteger(s.checkpoint)&&s.checkpoint>0&&
     s.packageId===packageId&&s.key===toHex(publicKey)&&s.view.generation===generation&&
     s.marketVersion===marketVersion&&s.listingVersion===listingVersion&&s.inCustody===true&&
     s.legacyFrozen===true&&s.view.paused===false);
    return s;
   };
   const initial=await read(buyer);
   // Resolve against a fresh, consistent DB snapshot on each side of signing.
   async function authorize(state){
    const db=await pool.connect();
    let terms,discard=false;
    try{
     await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
     terms=await prepareTerms(db,client,async()=>state,buyer,invite);
     if(terms.root!==buyer){
      const root=await read(terms.root,state.checkpoint);
      requireOK(root.checkpoint===state.checkpoint);
      const linked=await prepareTerms(db,client,async()=>root,terms.root,null);
      requireOK(linked.root===terms.root&&linked.recipient===terms.recipient);
     }
     await db.query('COMMIT');
    }catch(error){
     try{await db.query('ROLLBACK')}catch{discard=true}
     throw error;
    }finally{db.release(discard)}
    return terms;
   }
   const terms=await authorize(initial);
   requireOK(await revalidate(request,session)===true&&session.expires>Date.now()&&Math.abs(Date.now()-initial.view.time)<15000);
   const signature=await sign(encodeTerms(terms));
   await reviewQuote(terms,signature,publicKey,buyer);
   // A pause or rotation during authorization invalidates the original snapshot.
   const latest=await read(buyer);
   requireOK(latest.checkpoint>=initial.checkpoint&&latest.view.consents===15&&
     ['market','listing','original','price','revision'].every(k=>latest.view[k]===terms[k])&&
     Number.isSafeInteger(latest.view.time)&&Math.abs(Date.now()-latest.view.time)<15000);
   const current=await authorize(latest);
   requireOK(current.root===terms.root&&current.recipient===terms.recipient);
   await saveQuote(terms,pins,initial.checkpoint,signature);
   requireOK(await revalidate(request,session)===true&&session.expires>Date.now()&&terms.expires>Date.now());
   return Response.json({terms,signature:toHex(signature)},{headers});
  }catch{
   return Response.json({error:'Refresh checkout'},{status:409,headers});
  }
 };
}
