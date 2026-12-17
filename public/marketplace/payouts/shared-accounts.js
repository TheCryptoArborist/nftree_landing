import { accounts } from '../admin/session.js';
import { destinations, projectAdmin } from '../payout-proof.js';

export function sharedAccounts(wallet) {
  const list=[...new Map(accounts(wallet).map(a=>[a.address,a])).values()];
  const matches=list.filter(a=>destinations.includes(a.address) || a.address===projectAdmin);
  return {list,matches,key:JSON.stringify(list.map(a=>a.address))};
}

// Keep observing even when the wallet locks or shares an unrelated account.
export function watchShared(wallet,render) {
  let active=true, previous;
  const refresh=(force=false)=>{
    if (!active) return;
    const next=sharedAccounts(wallet);
    if (!force && next.key===previous) return;
    previous=next.key;
    render(next);
  };
  const unsubscribe=wallet.features['standard:events']?.on?.('change',event=>{
    if (event.accounts) refresh(true);
  });
  refresh();
  return {refresh,stop(){active=false; unsubscribe?.();}};
}
