export const validCode = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validWallet = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);

export const SUI_NETWORK = 'sui:mainnet';
export const REFERRAL_BPS = 400;
export const suiLinkSeed = wallet => 'nftree.net/mainnet/affiliate/v1/'+wallet;

export function proofText({network = SUI_NETWORK, wallet, purpose, code, recipient, nonce, expires}) {
  // Preserve the exact v1 signed bytes, including the network label.
  if (network !== SUI_NETWORK) throw Error('Unsupported referral network.');
  const actions = {
    register: 'Register this wallet for a free '+(REFERRAL_BPS/100)+'% referral link and view my dashboard.',
    dashboard: 'View my private referral dashboard.',
    confirm: 'Confirm this referrer for 30 days on eligible official NFTree sales.',
  };
  return [
    'NFTree.net | https://nftree.net | Sui mainnet',
    actions[purpose],
    'Wallet '+wallet,
    ...(purpose === 'confirm' ? ['Referrer '+recipient, 'Code '+code] : []),
    'Personal message only. No payment, transfer or transaction approval.',
    'Expires '+expires, 'Nonce '+nonce,
  ].join('\n');
}
