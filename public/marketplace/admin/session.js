import { admin, message } from './model.js?v=6';

export function accounts(wallet) {
  return Array.from(wallet?.accounts ?? []).filter(a =>
    /^0x[0-9a-f]{64}$/.test(a.address) && a.chains?.includes('sui:mainnet'));
}

export function providers(registry) {
  return registry.get().filter(wallet => wallet.features?.['standard:connect']?.connect
    && wallet.features?.['sui:signPersonalMessage']?.signPersonalMessage);
}

export function hasAdmin(wallet) {
  return accounts(wallet).some(a=>a.address === admin);
}

// The homepage may have selected any other address. Never restore it here.
export async function requestAccounts(wallet) {
  if (!hasAdmin(wallet)) await wallet.features['standard:connect'].connect();
  return accounts(wallet);
}

export function watchAccounts(wallet,changed) {
  return wallet?.features?.['standard:events']?.on?.('change',event=>{
    if (event.accounts) changed(event.accounts.some(a =>
      a.address === admin && a.chains?.includes('sui:mainnet')));
  });
}

export async function signReview(wallet,time,nonce) {
  const account = accounts(wallet).find(a=>a.address === admin);
  if (!account) throw Error('Admin account unavailable');
  const {signature} = await wallet.features['sui:signPersonalMessage'].signPersonalMessage({
    account, message:new TextEncoder().encode(message(time,nonce,globalThis.location?.origin))
  });
  if (!signature || !hasAdmin(wallet)) throw Error('Wallet changed');
  return signature;
}
