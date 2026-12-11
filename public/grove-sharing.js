import {normalizeName} from './suins-names.js';
export const validAddress = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/i.test(value);
export const layouts = ['gallery','spotlight','mosaic','rarity'];
export function sharedGallery(pathname) {
  const match = pathname.match(/^\/grove\/([^/]+)\/?$/);
  if(!match)return null;
  let value;try{value=decodeURIComponent(match[1]);}catch{return {invalid:true,address:''};}
  if(validAddress(value))return {address:value.toLowerCase(),invalid:false};
  const name=normalizeName(value);return {address:'',name,invalid:!name};
}
export function galleryLink(owner, layout = 'gallery', origin = 'https://nftree.net') {
  if (!validAddress(owner) && !normalizeName(owner)) throw new Error('Invalid gallery address');
  const url = new URL(`/grove/${(normalizeName(owner)||owner.toLowerCase())}`,origin);
  if (layouts.includes(layout) && layout !== 'gallery') url.searchParams.set('layout',layout);
  return url.href;
}
