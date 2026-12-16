import { REFERRAL_BPS, validWallet } from './protocol.js';

export const poolPrice = '25000000000';
export const destinations = Object.freeze([
  '0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f',
  '0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08',
  '0x18d72fc2a3df6d92d0806da3b04d92be056e2d6d35882a56c16ddb25f48d35d6',
  '0x0de00c55730739622b2f7acc92ca571d3c344b219e7c0d63a3660d58774c83f1',
]);

export function allocation(price, referred) {
  if (typeof price !== 'string' || !/^[1-9]\d{0,19}$/.test(price) || typeof referred !== 'boolean')
    throw Error('Invalid sale price or referral.');
  const total = BigInt(price);
  if (total >= 2n**64n || total % 200n) throw Error('Price cannot be split exactly.');
  const treasury = total * 8000n / 10000n;
  const donation = total * 500n / 10000n;
  const referral = referred ? total * BigInt(REFERRAL_BPS) / 10000n : 0n;
  const each = total * (referred ? 550n : 750n) / 10000n;
  if (treasury + donation + referral + each*2n !== total) throw Error('Invalid allocation.');
  return {treasury:String(treasury), donation:String(donation), referral:String(referral),
    developer:String(each), project:String(each*2n)};
}

export function payouts(price, recipient) {
  if (recipient !== null && !validWallet(recipient)) throw Error('Invalid recipient.');
  const split = allocation(price,recipient !== null);
  return [destinations[0],destinations[1],recipient,destinations[2],destinations[3]]
    .map((address,leg)=>({leg,address,amount:[split.treasury,split.donation,split.referral,
      split.developer,split.developer][leg]})).filter(row=>row.address !== null);
}
