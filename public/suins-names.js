// Dot-form gallery URLs also accept SuiNS's member@community input notation.
export function normalizeName(value) {
 if(typeof value!=='string')return '';
 let name=value.trim().toLowerCase();
 if(name.includes('@')){const parts=name.split('@');if(parts.length!==2||!parts[1])return '';name=(parts[0]?parts[0]+'.':'')+parts[1]+'.sui';}
 if(name.length>235||!name.endsWith('.sui'))return '';
 const labels=name.slice(0,-4).split('.');
 return labels.every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))?name:'';
}
export async function resolveGalleryName(name,signal){
 const normalized=normalizeName(name);if(!normalized)throw Error('Enter a SuiNS name such as crypto-arborist.sui.');
 const response=await fetch(`/api/nftree-name?name=${encodeURIComponent(normalized)}`,{signal});const data=await response.json();
 if(!response.ok)throw Error(data.error||'Name lookup is unavailable. Please try again.');
 return data;
}
