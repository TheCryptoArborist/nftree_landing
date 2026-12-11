export const isAddress = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);
export const emptyProfile = () => ({bio:'',avatar:'',showcase:[],layout:'gallery'});
export function normalizeProfile(value) {
  if (!value || typeof value.bio !== 'string' || value.bio.length > 240 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value.bio)) throw new Error('Keep your bio to 240 characters.');
  if (!Array.isArray(value.showcase) || value.showcase.length > 3 || value.showcase.some(id=>!isAddress(id)) || new Set(value.showcase).size!==value.showcase.length) throw new Error('Choose up to three different NFTrees.');
  if (typeof value.avatar !== 'string' || value.avatar && !isAddress(value.avatar)) throw new Error('Choose an NFTree avatar.');
  if (!['gallery','spotlight','mosaic','rarity'].includes(value.layout)) throw new Error('Choose a gallery layout.');
  return {bio:value.bio.trim(),avatar:value.avatar,showcase:[...value.showcase],layout:value.layout};
}
export function profileMessage({owner,profile,revision,issuedAt}) {
  if (!isAddress(owner) || !Number.isSafeInteger(revision) || revision<0 || !Number.isSafeInteger(issuedAt)) throw new Error('Invalid profile request.');
  return 'NFTree.net collector profile\nPublish my public bio, NFTree avatar, showcase and gallery layout.\nThis message does not authorize transactions or transfers.\nDomain: nftree.net\n'+JSON.stringify({owner,profile:normalizeProfile(profile),revision,issuedAt},null,2);
}
