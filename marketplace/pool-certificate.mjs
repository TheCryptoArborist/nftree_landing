// Offline verification only. The caller must provide an independently trusted
// previous epoch-end checkpoint digest. Never learn that pin from a receipt.
import {bls12_381} from '@noble/curves/bls12-381.js';
import {blake2b} from '@noble/hashes/blake2.js';
import {fromBase64,toBase58,toHex} from '@mysten/sui/utils';
const bls=bls12_381.shortSignatures;
const check=(v,m)=>{if(!v)throw Error(m)};
function parse(c){
 const raw=fromBase64(c.summaryBcs);
 check(raw.length>=132&&raw.length<65536,'Summary length');
 const digest=toBase58(blake2b(new Uint8Array([...new TextEncoder().encode('CheckpointSummary::'),...raw]),{dkLen:32}));
 const view=new DataView(raw.buffer,raw.byteOffset,raw.length);
 const epoch=Number(view.getBigUint64(0,true)),sequence=c.sequenceNumber;
 check(Number.isSafeInteger(epoch)&&Number.isSafeInteger(sequence)&&sequence>0&&
 view.getBigUint64(8,true)===BigInt(sequence)&&digest===c.digest,'Summary identity');
 return {epoch,sequence,digest,raw,view};
}
export function committee(boundary,pin){
 const {raw,view,digest,epoch,sequence}=parse(boundary);
 check(pin?.digest===digest&&pin.sequence===sequence&&pin.epoch===epoch,'Epoch pin');
 check(raw[24]===32&&raw[57]===1&&raw[58]===32,'Summary format');
 let i=131;
 const count=raw[i++];
 check(count<4,'Commitments');
 for(let j=0;j<count;j++){
  check([0,1].includes(raw[i++])&&raw[i++]===32,'Commitment format');i+=32;
 }
 check(raw[i++]===1,'Missing epoch transition');
 let size=raw[i++];
 if(size>=128){const hi=raw[i++];check(hi>0&&hi<=3,'Committee size');size=size-128+128*hi}
 const keys=[],seen=new Set();
 let total=0;
 for(let j=0;j<size;j++){
  check(raw[i++]===96,'Public key length');
  const key=raw.slice(i,i+96);i+=96;
  const weight=Number(view.getBigUint64(i,true));i+=8;
  check(weight>0&&weight<=10000&&!seen.has(toHex(key)),'Committee entries');
  seen.add(toHex(key));keys.push({key,weight});total+=weight;
 }
 check(total===10000,'Committee weight');
 return {epoch:epoch+1,sequence,keys};
}
export function certificate(c,committee){
 const {epoch,sequence,digest,raw,view}=parse(c);
 check(raw[24]===32&&raw[57]===1&&raw[58]===32,"Unsupported summary");
 const {signersMap,signature}=c.validatorSignatures;
 check(epoch===committee.epoch&&sequence>committee.sequence&&Array.isArray(signersMap),'Wrong epoch');
 let last=-1,stake=0;
 const keys=signersMap.map(index=>{
  check(Number.isInteger(index)&&index>last&&index<committee.keys.length,'Signer indices');
  last=index;
  const {weight,key}=committee.keys[index]; stake+=weight;const id=toHex(key); if(!cached.has(id))cached.set(id,bls12_381.G2.Point.fromBytes(key));return cached.get(id);
 });
 check(stake>=6667,'Insufficient stake');
 const message=bls.hash(Uint8Array.of(2,0,0,...raw,...raw.slice(0,8)));
 const sig=fromBase64(signature);
 check(sig.length===48&&bls.verify(sig,message,bls.aggregatePublicKeys(keys)),'Validator signature');
 return {epoch,sequence,digest,stake,signers:keys.length,timeMs:Number(view.getBigUint64(123,true))};
}
const cached=new Map();
