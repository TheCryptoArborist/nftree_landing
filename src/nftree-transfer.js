import {Transaction} from '@mysten/sui/transactions';
import {normalizeName} from '../public/suins-names.js';
const NFTREE_TYPE='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const address=value=>typeof value==='string'&&/^0x[a-f0-9]{64}$/i.test(value);
export async function reviewTransfer({client,owner,id,recipient}){
 if(!address(owner)||!address(id))throw Error('Invalid wallet or NFTree.');
 const input=String(recipient||'').trim(),name=normalizeName(input);
 let destination;
 if(address(input))destination=input.toLowerCase();
 else if(name){const result=await client.resolveNameServiceAddress({name,signal:AbortSignal.timeout(10000)});destination=result.address?.toLowerCase();if(!destination)throw Error('This SuiNS name has no active recipient address.');}
 else throw Error('Enter a full Sui wallet address or a valid SuiNS name.');
 if(!address(destination)||/^0x0{64}$/.test(destination))throw Error('The recipient address is invalid.');
 if(destination===owner.toLowerCase())throw Error('Choose a recipient other than your connected wallet.');
 const {object}=await client.core.getObject({objectId:id,include:{json:true,display:true},signal:AbortSignal.timeout(10000)});
 if(object.type!==NFTREE_TYPE)throw Error('Only NFTrees can be sent from this gallery.');
 if(object.owner?.AddressOwner?.toLowerCase()!==owner.toLowerCase())throw Error('This NFTree is not held directly in your wallet. Kiosk-held, listed, or transferred NFTs cannot be sent here.');
 return {owner:owner.toLowerCase(),id,recipient:destination,recipientInput:name||destination,recipientName:name||'',name:object.display?.output?.name||object.json?.name||'NFTree',rarity:object.json?.rarity||'',objectRef:{objectId:object.objectId,version:object.version,digest:object.digest}};
}
export async function buildReviewedTransfer({client,review}){
 const fresh=await reviewTransfer({client,owner:review.owner,id:review.id,recipient:review.recipientInput});
 if(fresh.recipient!==review.recipient)throw Error('The SuiNS recipient changed since your review. Review the address again before sending.');
 const transaction=new Transaction();transaction.setSender(fresh.owner);transaction.transferObjects([transaction.objectRef(fresh.objectRef)],transaction.pure.address(fresh.recipient));return transaction;
}
