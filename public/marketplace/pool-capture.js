// Launch requires a separate reviewed release with matching server configuration.
export const trackPoolSales=false;
const key=wallet=>'nftree:pool:pending:'+wallet;
const valid=d=>typeof d==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(d);
export function pendingSale(wallet){
 const digest=localStorage.getItem(key(wallet));
 if(digest!==null&&!valid(digest))throw Error('Check your saved pool receipt before continuing.');
 return digest;
}
export function rememberSale(wallet,digest){
 if(!valid(digest)||pendingSale(wallet))throw Error('Check the previous pool purchase first.');
 localStorage.setItem(key(wallet),digest);
 if(pendingSale(wallet)!==digest)throw Error('Could not save purchase reference.');
}
export function forgetSale(wallet,digest){
 if(pendingSale(wallet)===digest)localStorage.removeItem(key(wallet));
}
export async function capture(action,wallet,fields){
 if(!trackPoolSales||location.origin!=='https://nftree.net'||window.top!==window||
    !valid(fields.digest)||!['poolConsent','poolReceipt'].includes(action))throw Error('Tracking unavailable.');
 const response=await fetch('/.netlify/functions/nftree-partners',{method:'POST',cache:'no-store',redirect:'error',
  headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),
  body:JSON.stringify({...fields,wallet,action,network:'sui:mainnet'})});
 const data=await response.json();
 if(!response.ok||data.payments!==false||data.network!=='sui:mainnet'||data.wallet!==wallet||
    data.digest!==fields.digest||data[action==='poolConsent'?'accepted':'recorded']!==true)
   throw Error('Could not confirm pool review.');
 return data;
}
export async function checkReceipt(wallet,digest){
 await capture('poolReceipt',wallet,{digest});
 forgetSale(wallet,digest);
}

// Keep recovery accessible even when the last item sold or the wallet no
// longer has enough SUI to open the purchase flow.
export function receiptControl(anchor,wallet,busy){
 document.getElementById('pendingPoolReceipt')?.remove();
 if(!trackPoolSales||!wallet||busy||!anchor)return;
 let digest;
 try{digest=pendingSale(wallet)}catch{
  anchor.textContent='Check your browser storage before starting another purchase.';
  return;
 }
 if(!digest)return;
 const control=document.createElement('button');
 control.id='pendingPoolReceipt';
 control.type='button';
 control.className='button button-secondary';
 control.textContent='Check previous purchase';
 control.onclick=async()=>{
  control.disabled=true;
  try{
   await checkReceipt(wallet,digest);
   if(control.isConnected){
    control.remove();
    anchor.textContent='Previous purchase recorded. No new purchase was submitted.';
   }
  }catch{
   if(control.isConnected){
    control.disabled=false;
    anchor.textContent='Receipt still unconfirmed. Do not buy again. Transaction '+digest;
   }
  }
 };
 anchor.after(control);
}
