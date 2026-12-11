export const validAddress = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/i.test(value);
export const layouts = ['gallery','spotlight','mosaic','rarity'];
export function sharedGallery(pathname) {
  const match = pathname.match(/^\/grove\/([^/]+)\/?$/);
  return match ? {address:validAddress(match[1]) ? match[1].toLowerCase() : '',invalid:!validAddress(match[1])} : null;
}
export function galleryLink(owner, layout = 'gallery', origin = 'https://nftree.net') {
  if (!validAddress(owner)) throw new Error('Invalid gallery address');
  const url = new URL(`/grove/${owner.toLowerCase()}`,origin);
  if (layouts.includes(layout) && layout !== 'gallery') url.searchParams.set('layout',layout);
  return url.href;
}
