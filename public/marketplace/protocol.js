export const validCode = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validWallet = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);

export const SUI_NETWORK = 'sui:mainnet';
export const REFERRAL_BPS = 400;
export const suiLinkSeed = wallet => 'nftree.net/mainnet/affiliate/v1/'+wallet;

export function proofText({network = SUI_NETWORK, wallet, purpose, code, recipient, nonce, expires, review, root}) {
  // Preserve the exact v1 signed bytes, including the network label.
  if (network !== SUI_NETWORK) throw Error('Unsupported referral network.');
  const actions = {
    register: 'Register this wallet for a free '+(REFERRAL_BPS/100)+'% referral link and view my dashboard.',
    review: 'Review an official NFTree sale. No purchase authorization.',
    poolPreview: 'Check my sales pool referrer only. This does not authorize a purchase or payout.',
    poolLedger: 'Read the private NFTree pool settlement ledger only. No payout approval.',
    dashboard: 'View my private referral dashboard.',
    bind: 'Permanently bind my buyer account to this referrer. This cannot be changed or undone.',
    link: 'Permanently link these verified wallets for referral attribution. This cannot be changed or undone.',
  };
  if (!Object.hasOwn(actions,purpose)) throw Error('Unknown proof purpose.');
  return [
    'NFTree.net | https://nftree.net | Sui mainnet',
    actions[purpose],
    'Wallet '+wallet,
    ...(purpose === 'link' ? ['Original Sui wallet '+root] : []),
    ...(['bind','link'].includes(purpose) ? ['Referrer '+recipient, 'Code '+code,
      '4% of every eligible official purchase from linked wallets goes to this referrer forever.',
      'Only this signature request expires. The referral does not expire.'] : []),
    ...(purpose === 'review' ? [
      'Market '+review.market, 'Listing '+review.listing+' revision '+review.revision,
      'NFT '+review.id, 'Total '+review.price+' MIST',
      'Show my verified referral and payout breakdown for this listing.',
    ] : []),
    'Personal message only. No payment, transfer or transaction approval.',
    'Expires '+expires, 'Nonce '+nonce,
  ].join('\n');
}

// A separate, explicit consent step. A dashboard or review signature cannot
// authorize this order. No transaction is constructed by the browser here.
export function orderConsent(order) {
  const labels = ['Tree Treasury','Tree Fund donation','Referrer','Developer 1','Developer 2'];
  return [
    'NFTree.net | https://nftree.net | Sui mainnet | order v2',
    'Request one purchase draft for this exact breakdown. No funds will move.',
    'Wallet '+order.buyer, 'Market '+order.market+' generation '+order.generation,
    'Listing '+order.listing+' revision '+order.revision, 'NFT '+order.id,
    order.fixed ? 'Official fixed price' : 'Individual project price',
    'Total '+order.price+' MIST before gas',
    order.code ? 'Referral '+order.code+(order.permanent ? ' permanent' : ' until '+order.until) : 'No referral',
    ...[...order.legs].sort((a,b)=>a.leg-b.leg).map(leg=>
      labels[leg.leg]+' '+leg.amount+' MIST to '+leg.address),
    'This draft expires. Permanent referral choices remain in effect.',
    'Expires '+new Date(order.expires).toISOString(), 'Nonce '+order.nonce,
  ].join('\n');
}
