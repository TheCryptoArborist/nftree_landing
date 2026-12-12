// Pass only current ownership-checked profiles, never raw directory rows.
export function memberAvatar(member,size){
 const img=new Image(size,size);
 const fallback='https://tree-token.xyz/community/tree-avatar.jpg';
 const id=member?.avatar||member?.highlight?.id||member?.featured?.[0]?.id;
 img.className='tree-avatar';img.alt='';img.referrerPolicy='no-referrer';
 img.style.cssText='box-sizing:border-box;flex:none;vertical-align:middle;object-fit:cover;border-radius:50%;border:1px solid #49ba9c;background:#092825';
 if(/^0x[a-f0-9]{64}$/.test(id)){
  img.onerror=()=>{img.onerror=null;img.src=fallback};
  img.src='https://nftree.net/api/nftree-artwork?id='+id;
 }else img.src=fallback;
 return img;
}
