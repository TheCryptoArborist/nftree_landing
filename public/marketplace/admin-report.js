import {projectAdmin, destinations, roles} from './payout-proof.js';
export const adminOrigin='https://admin.nftree.net';

export function reportMessage({wallet,purpose,time,nonce}) {
 const role=destinations.indexOf(wallet);
 const action=purpose==='poolLedger' && (wallet===projectAdmin || role===1)
   ? 'Read signed referral review details, pool receipts, commissions and treasury distributions.'
   : purpose==='payoutStatus' && wallet===projectAdmin ? 'Read recorded payout verification dates.'
   : purpose==='payoutProof' && role>=0 ? 'Verify '+roles[role]+' control for this session only.' : null;
 if(!action || typeof nonce!=='string' || !/^[a-f0-9]{64}$/.test(nonce) || !Number.isSafeInteger(time)) throw Error('Invalid report');
 return [adminOrigin+' | Sui mainnet | Read-only v1',action,wallet,
  'No payment, transfer, listing or permission to spend.',
  'Expires '+new Date(time+120000).toISOString(),'Nonce '+nonce].join('\n');
}

export async function readReport(wallet,purpose,sign,current){
 if(location.origin!==adminOrigin || window.top!==window || !current())throw Error();
 const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
 const proof={wallet,purpose,time:Date.now(),nonce};
 const {signature}=await sign(reportMessage(proof));
 if(!signature||!current()||Date.now()>=proof.time+120000)throw Error();
 const response=await fetch('/reports',{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
  headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(18000),body:JSON.stringify({...proof,signature})});
 const data=await response.json();
 if(!response.ok||!current()||data.wallet!==wallet||data.purpose!==purpose||data.network!=='sui:mainnet'||data.payments!==false)throw Error();
 return data;
}
