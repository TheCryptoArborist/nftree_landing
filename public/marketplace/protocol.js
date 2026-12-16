export const validCode = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const validWallet = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);

export function proofText({wallet, purpose, code, recipient, nonce, expires}) {
  const actions = {
    register: 'Register this wallet for a free 4% referral link and view my dashboard.',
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
