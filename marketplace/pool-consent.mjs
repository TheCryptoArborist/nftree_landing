export function poolConsent(r){
 return ['NFTree.net | Sui mainnet | Original pool purchase review',
  'Buyer '+r.buyer,'Pool '+r.pool_id,'Transaction '+r.digest,
  '25 SUI plus gas. Tree Treasury 20 SUI. Tree Fund reserve 1.25 SUI.',
  r.recipient?'4% referral 1 SUI to '+r.recipient+'. Project dev fee 2.75 SUI.':
   'No referral. Project dev fee 3.75 SUI.',
  'Distribution requires separate treasury settlement after delivery.',
  'Personal message only. No transfer or payment authorization.',
  'Nonce '+r.nonce,'Expires '+new Date(r.expires_at).toISOString()].join('\n');
}
