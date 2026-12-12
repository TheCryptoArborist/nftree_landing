// Display only. The calling game remains responsible for access and records.
const isId=value=>typeof value==='string'&&/^0x[0-9a-f]{64}$/.test(value);
export function showPlayer(host,wallet){
 const owner=wallet?.toLowerCase();
 if(!isId(owner))return ()=>{};
 const root=document.createElement('div');
 root.style.cssText='margin:10px auto;max-width:440px;white-space:normal;overflow-wrap:anywhere;font:14px/1.4 system-ui;text-align:left;';
 const link=document.createElement('a');
 link.style.cssText='display:flex;gap:10px;align-items:center;border:1px solid #377362;border-radius:12px;background:linear-gradient(110deg,#072622,#1d1333);color:#9af8d9;text-decoration:none;padding:10px 12px;min-height:42px;box-sizing:border-box';
 link.href='https://tree-token.xyz/community/';
 link.target='_blank';link.rel='noopener noreferrer';
 link.textContent='TREE Community ↗';
 root.append(link);host.append(root);
 let current;
 async function load(){
  current?.abort();
  const controller=current=new AbortController();
  const timer=setTimeout(()=>controller.abort(),22000);
  link.href='https://tree-token.xyz/community/';
  link.textContent='TREE Community ↗';
  try{
   const response=await fetch('https://nftree.net/.netlify/functions/tree-members?player=1&owner='+owner,
    {signal:controller.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
   if(!response.ok)return;
   const {member:m}=await response.json();
   if(controller.signal.aborted)return;
   if(!m){link.textContent='Join TREE or enable your player profile ↗';return}
   if(m.owner!==owner||!m.nickname)return;
   link.href+='?member='+owner;
   const copy=document.createElement('span'),title=document.createElement('strong');
   title.textContent=m.nickname+' · View profile ↗'; title.style.cssText='display:block;color:#ffe07e;font-size:15px';
   const labels=[m.founding?'Founding Member':'TREE Member',m.rarity&&m.rarity+' collector',m.suinsName&&'✓ '+m.suinsName];
   copy.append(title,labels.filter(Boolean).join(' · '));copy.style.minWidth='0';
   link.replaceChildren(copy);
   if(isId(m.avatar)){
    const photo=new Image(48,48);photo.alt='';photo.referrerPolicy='no-referrer';
    photo.style.cssText='flex:none;width:48px;height:48px;object-fit:contain;border-radius:10px';
    photo.onerror=()=>photo.remove();
    photo.src='https://nftree.net/api/nftree-artwork?id='+m.avatar;
    link.prepend(photo);
   }
  }catch{/* Keep the community link when identity is offline. */}
  finally{clearTimeout(timer)}
 }
 load();
 window.addEventListener('focus',load);
 return ()=>{current?.abort();window.removeEventListener('focus',load);root.remove()};
}
