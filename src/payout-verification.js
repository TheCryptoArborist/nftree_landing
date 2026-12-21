import {parseSerializedSignature} from '@mysten/sui/cryptography';
import {ZkLoginPublicIdentifier} from '@mysten/sui/zklogin';
import {isValidTransactionSignature} from '@mysten/sui/verify';
import {toBase64} from '@mysten/sui/utils';

// Keep every signature in memory until the user explicitly chooses submission.
export async function checkLocal(bytes,signature,address){
  const parsed=parseSerializedSignature(signature);
  if(parsed.signatureScheme!=='ZkLogin'){
    if(!await isValidTransactionSignature(bytes,signature,{address}))throw Error('Invalid signature');
    return false;
  }
  const identifier=new ZkLoginPublicIdentifier(parsed.publicKey);
  const inner=toBase64(Uint8Array.from(parsed.zkLogin.userSignature));
  if(!identifier.verifyAddress(address) ||
    !['ED25519','Secp256k1','Secp256r1'].includes(parseSerializedSignature(inner).signatureScheme) ||
    !await isValidTransactionSignature(bytes,inner))throw Error('Invalid session signature');
  // The session key alone cannot prove ownership. Require the network proof as well.
  return true;
}

export async function checkProof(message,signature,author,signal){
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json'},signal,
    body:JSON.stringify({
      query:'query PayoutProof($m:Base64!,$s:Base64!,$a:SuiAddress!){chainIdentifier verifySignature(message:$m,signature:$s,author:$a,intentScope:TRANSACTION_DATA){success}}',
      variables:{m:message,s:signature,a:author}
    })
  });
  if(!response.ok)throw Error('Proof unavailable');
  const {data,errors}=await response.json();
  if(errors?.length || data?.chainIdentifier!=='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S' ||
    data?.verifySignature?.success!==true)throw Error('Proof unverified');
}
