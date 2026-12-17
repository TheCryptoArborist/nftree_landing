import { destinations } from './allocation.js';
export { destinations };
import { SUI_NETWORK, validCode } from './protocol.js';

export const roles = Object.freeze(['Tree Treasury','Tree Fund donation reserve','Developer 1','Developer 2']);
export const projectAdmin = '0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';

export function payoutMessage({network,purpose,wallet,nonce,expires}) {
  const role = destinations.indexOf(wallet);
  const read = purpose==='payoutStatus';
  if (network!==SUI_NETWORK || !validCode(nonce) || new Date(expires).toISOString()!==expires ||
      (read ? wallet!==projectAdmin : purpose!=='payoutProof' || role<0)) throw Error('Invalid payout challenge.');
  return [
    'NFTree.net | https://nftree.net | Sui mainnet | payout control v1',
    read ? 'Read project payout verification dates only.' : 'Prove control of the '+roles[role]+' payout wallet only.',
    'Wallet '+wallet,
    'No payment, transfer, listing, key approval or permission to spend.',
    'Expires '+expires, 'Nonce '+nonce,
  ].join('\n');
}
