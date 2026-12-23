// Reviewed source configuration only. Never populate from a URL, wallet or API response.
// The installed package remains on the original preview until explicitly repinned.
export const previewRelease = null;
export function previewPolicy(pins){
 if(pins===null)return Object.freeze({generation:'1',fields:''});
 const {generation,packageId,publicKey}=pins;
 if(typeof generation!=='string'||!/^[1-9][0-9]{0,19}$/.test(generation)||
    BigInt(generation)<2n||BigInt(generation)>=2n**64n||
    typeof packageId!=='string'||!/^0x[0-9a-f]{64}$/.test(packageId)||BigInt(packageId)===0n||
    !Array.isArray(publicKey)||publicKey.length!==32||
    !Array.from(publicKey).every(x=>Number.isInteger(x)&&x>=0&&x<256)||!publicKey.some(Boolean))
   throw Error('Invalid preview release');
 // The empty Move key struct encodes its dummy bool as zero. The value is a BCS byte vector.
 const keyType=packageId+'::dual::CheckoutKey';
 return Object.freeze({generation,packageId,key:btoa(String.fromCharCode(32,...publicKey)),
   fields:`release:package(address:"${packageId}"){address}
    signing:object(address:$market){dynamicField(name:{type:"${keyType}",bcs:"AA=="}){
      value{... on MoveValue{bcs type{repr}}}
    }}`});
}
export const preview=previewPolicy(previewRelease);
