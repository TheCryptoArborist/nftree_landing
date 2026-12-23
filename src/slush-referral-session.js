import {referralClient} from './referral-client.js';

// Mount once per connected account. Call login only from an explicit user action.
export function slushSession(current,adapter=window.NFTreeWalletMint){
 const {walletName,buyer}=current();
 let disposed=false;
 function read(){
  const state=current();
  if(disposed||!/^Slush( Wallet)?$/i.test(walletName)||state?.walletName!==walletName||
     state.buyer!==buyer||state.network!=='sui:mainnet')throw Error('Reconnect Slush on Sui mainnet');
  return state;
 }
 read();
 const client=referralClient(read,async(accountAddress,message)=>{
  read();
  const {signature}=await adapter.signCheckoutLogin({walletName,accountAddress,message});
  read();
  return signature;
 });
 function change({detail}){
  if(detail?.accountAddress!==buyer||detail?.walletName!==walletName)dispose();
 }
 function dispose(){
  if(disposed)return;
  disposed=true;
  client.invalidate();
  window.removeEventListener('nftree:account',change);
  window.removeEventListener('pagehide',dispose);
 }
 window.addEventListener('nftree:account',change);
 window.addEventListener('pagehide',dispose);
 return {...client,dispose};
}
