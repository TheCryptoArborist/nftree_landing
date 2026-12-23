// No transaction signing or submission methods. Pass the active Slush account
// and a personal-message adapter only from a user-initiated review.
export function referralClient(current,signMessage){
 const origin='https://nftree.net';
 const check=ok=>{if(!ok)throw Error('Refresh wallet review')};
 async function post(path,body,buyer){
  check(location.origin===origin && window.top===window);
  const res=await fetch('/.netlify/functions/nftree-'+path,{method:'POST',credentials:'same-origin',
   cache:'no-store',redirect:'error',headers:{...(buyer?{'X-NFTree-Wallet':buyer}:{}),'Content-Type':'application/json'},
   signal:AbortSignal.timeout(15000),body:JSON.stringify(body)});
  check(res.ok);
  return res.json();
 }
 const auth=body=>post('wallet-session',body);
 let session,version=0,authRequest;
 function invalidate(){version++;session=null}
 async function exchange(body){
  check(!authRequest);
  try{authRequest=auth(body);return await authRequest}finally{authRequest=null}
 }
 function active(){
  const {buyer,network}=current();
  check(session&&session.buyer===buyer&&network==='sui:mainnet'&&session.until>Date.now());
  return session;
 }
 async function request(path,body){
  const before=active();
  const value=await post(path,body,before.buyer);
  check(active()===before);
  return value;
 }
 return {
  async login(){
   check(!authRequest);
   invalidate();
   const attempt=version;
   const {buyer,network}=current();
   check(network==='sui:mainnet'&&/^0x[a-f0-9]{64}$/.test(buyer));
   const {message,nonce,expires}=await exchange({action:'challenge',buyer});
   check(version===attempt&&current().buyer===buyer&&current().network===network&&Date.parse(expires)>Date.now()&&Date.parse(expires)<=Date.now()+95000&&
    /^[0-9a-f]{64}$/.test(nonce)&&message===['NFTree.net | Wallet sign-in | Sui mainnet',
      'Origin https://nftree.net','Wallet '+buyer,
      'Sign in for five minutes. No purchase, transfer or payout approval.',
      'Nonce '+nonce,'Expires '+expires].join('\n'));
   const proof=await signMessage(buyer,message);
   check(version===attempt&&current().buyer===buyer&&current().network===network&&Date.parse(expires)>Date.now());
   const result=await exchange({action:'verify',nonce,proof});
   check(version===attempt&&Date.parse(result.expires)>Date.now()&&Date.parse(result.expires)<=Date.now()+305000&&result.buyer===buyer&&current().buyer===buyer&&current().network===network);
   session={buyer,until:Date.parse(result.expires)};
   return buyer;
  },
  invalidate,
  expiresAt:()=>active().until,
  async logout(){
   invalidate();
   if(authRequest)await authRequest.catch(()=>{});
   await exchange({action:'logout'});
  },
  quote:invite=>request('quote',{invite}),
  pool:invite=>request('pool-review',{invite}),
  accept:(digest,proof)=>request('pool-review',{action:'accept',digest,proof}),
  treasury:digest=>request('treasury-review',{action:'review',digest}),
  approve:(digest,proof)=>request('treasury-review',{action:'approve',digest,proof})
 };
}
