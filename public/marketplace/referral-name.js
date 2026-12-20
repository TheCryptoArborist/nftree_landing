import {validWallet,validCode,SUI_NETWORK} from './protocol.js';

export function nameIssue(name) {
  if(typeof name!=='string'||!/^[a-zA-Z][a-zA-Z0-9]{2,23}$/.test(name))
    return 'Use 3–24 letters or numbers, starting with a letter.';
  const key=name.toLowerCase().replaceAll('0','o').replaceAll('1','i');
  if(/^(admin|nftree|treefund|treetreasury|treearcade|treetoken|thickquidity|official|support|helpdesk|security|moderator|staff|slush|mischieffinance|walletconnect|system|verify|airdrop|claim|refund|treasury|suisupport)/.test(key) ||
    ['tree','sui','root','api','null','undefined','login','wallet','marketplace','rewards','referrals','mint','help','team'].includes(key))
    return 'This name is reserved.';
  return '';
}
export const personalUrl=name=>'https://nftree.net/r/'+name;
export function nameMessage({name,wallet,code,network,nonce,expires}) {
  if(nameIssue(name)||network!==SUI_NETWORK||!validWallet(wallet)||!validCode(code)||
     !validCode(nonce)||!Number.isFinite(Date.parse(expires))||new Date(expires).toISOString()!==expires)
    throw Error('Invalid link request.');
  return ['NFTree.net | Claim my public referral link','Sui mainnet','Wallet '+wallet,
    personalUrl(name),'Referral code '+code,'One name per wallet. This name cannot be changed or transferred.',
    'No payment or buyer binding.','Nonce '+nonce,'Expires '+expires].join('\n');
}
