// Called only inside the consent transaction. Keep delayed receipt lookup
// independent of this admission window and never reset the cap on pause.
import {pilotPair,pilotPlan,accepting} from '../public/marketplace/pool-pilot.js';
import {validWallet} from '../public/marketplace/protocol.js';
export async function reservePilot(db,buyer,recipient,digest,plan=pilotPlan()){
 if(!validWallet(recipient)||buyer===recipient||!await pilotPair(buyer,recipient,plan))
  throw Error('Ineligible pool review');
 // A separate statement after the transaction lock sees the previous winner
 // under READ COMMITTED. A signed but abandoned checkout uses the one slot.
 await db.query('SELECT pg_advisory_xact_lock(724519, 401)');
 const {rows:[row]}=await db.query(`SELECT buyer,recipient,accepted_at,expires_at,
  clock_timestamp() AS checked_at,
  EXISTS (SELECT 1 FROM public.nftree_pool_reviews prior
    WHERE prior.network='sui:mainnet' AND prior.buyer=$2 AND prior.proof IS NOT NULL
    AND prior.digest<>$1) AS used
  FROM public.nftree_pool_reviews WHERE digest=$1 AND network='sui:mainnet' AND proof IS NOT NULL`,
  [digest,buyer]);
 if(!row||row.used!==false||row.buyer!==buyer||row.recipient!==recipient||
    !accepting(plan,+row.checked_at)||!(+row.accepted_at>=plan.start&&
    +row.accepted_at<=+row.checked_at&&+row.checked_at<+row.expires_at&&+row.expires_at<=plan.end))
  throw Error('Pilot closed or already reserved');
}
