// One lookup per full address even when podium, table and mobile cards coexist.
const rows=new Map();
let pending,interval,version=0;
const isId=value=>typeof value==='string'&&/^0x[0-9a-f]{64}$/.test(value);
function paint(host,member){
 host.replaceChildren();
 if(!member)return;
 const link=document.createElement('a');
 link.href='https://tree-token.xyz/community/?member='+member.owner;
 link.target='_blank';link.rel='noopener noreferrer';
 link.style.cssText='display:inline-flex;align-items:center;gap:6px;background:#14112b;border:1px solid #397760;border-radius:9px;padding:4px 6px;margin-top:5px;max-width:100%;box-sizing:border-box;white-space:normal;text-align:left;text-decoration:none;font:12px/1.35 system-ui;color:#affad6';
 const text=document.createElement('span');
 text.style.cssText='min-width:0;overflow-wrap:anywhere';
 const title=document.createElement('strong');
 title.style.cssText='display:block;color:#ffe189';
 title.textContent=member.nickname+' ↗';
 text.append(title,[member.founding?'Founding Member':'TREE Member',member.rarity&&member.rarity+' collector'].filter(Boolean).join(' · '));
 link.append(text);
 if(isId(member.avatar)){
  const image=new Image(36,36);
  image.alt='';image.loading='lazy';image.onerror=()=>image.remove();
  image.style.cssText='border-radius:6px;object-fit:contain;flex:none';
  image.src='/api/nftree-artwork?id='+member.avatar;
  link.prepend(image);
 }
 host.append(link);
}
async function query(params){
 const response=await fetch('/.netlify/functions/tree-members?'+params,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(22000)});
 if(!response.ok)throw Error('Profile unavailable');
 return response.json();
}
async function refresh(){
 const ticket=++version;
 const ids=[...rows.keys()];
 const show=(id,m)=>{if(version===ticket)rows.get(id)?.forEach(host=>paint(host,m))};
 const queue=[];
 while(ids.length&&ticket===version){
  const batch=ids.splice(0,25);
  try{
   const {enabled}=await query('board='+batch.join(','));
   for(const id of batch){
    if(Array.isArray(enabled)&&enabled.includes(id))queue.push(id);
    else show(id,null);
   }
  }catch{batch.forEach(id=>show(id,null))}
 }
 async function worker(){
  while(queue.length&&ticket===version){
   const id=queue.shift();
   try{
    const {boardMember:m}=await query('board=1&owner='+id);
    show(id,m?.owner===id&&m.nickname?m:null);
   }catch{show(id,null)}
  }
 }
 await Promise.all([worker(),worker(),worker(),worker()]);
}
function schedule(){
 clearTimeout(pending);
 pending=setTimeout(refresh,50);
}
export function register(host,address){
 const id=address?.toLowerCase();
 if(!isId(id))return;
 if(!rows.size){
  window.addEventListener('focus',schedule);
  interval=setInterval(()=>{if(!document.hidden)schedule()},120000);
 }
 if(!rows.has(id))rows.set(id,new Set());
 rows.get(id).add(host);
 schedule();
 return ()=>{
  host.replaceChildren();
  const set=rows.get(id);
  set.delete(host);
  if(!set.size)rows.delete(id);
  if(!rows.size){
   version++;
   clearTimeout(pending);clearInterval(interval);
   window.removeEventListener('focus',schedule);
  }
 };
}
