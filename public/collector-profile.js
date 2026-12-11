import {artwork} from '/grove-media.js';
import {emptyProfile,normalizeProfile,profileMessage} from '/collector-protocol.js';
const $=id=>document.getElementById(id);
const node=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
let activeOwner='',version=0,trees=[],shared=false,profile=emptyProfile(),identity='',generation=0,onChange=()=>{},ready=false;
export const collectorIdentity=()=>identity;
export function resetCollector(owner,isShared){
 activeOwner=owner;shared=isShared;generation++;ready=false;trees=[];profile=emptyProfile();identity='';
 $('collectorProfile').hidden=true;$('collectorEdit').hidden=true;$('collectorCard').hidden=true;
 $('collectorLoadStatus').textContent='';
 if($('collectorEditor').open)$('collectorEditor').close();
 if($('artworkCardDialog').open)$('artworkCardDialog').close();
}
function paint(){
 $('collectorProfile').hidden=false;$('collectorName').textContent=identity||`${activeOwner.slice(0,8)}…${activeOwner.slice(-6)}`;
 $('collectorBio').textContent=profile.bio;$('collectorBio').hidden=!profile.bio;
 $('collectorAvatar').replaceChildren();const avatar=trees.find(x=>x.id===profile.avatar);
 $('collectorAvatar').hidden=!avatar;if(avatar)$('collectorAvatar').append(artwork(avatar));
 $('collectorEdit').hidden=shared||!ready||(!trees.length&&!version);$('collectorCard').hidden=!trees.length;
}
export async function loadCollector(owner,items,isShared,change){
 const current=generation;trees=items.filter(x=>x.nftree);shared=isShared;onChange=change;
 $('collectorCard').hidden=!trees.length;
 try{
  const response=await fetch(`/api/nftree-collector?owner=${encodeURIComponent(owner)}`);const data=await response.json();
  if(current!==generation||owner!==activeOwner)return;
  if(!response.ok)throw Error(data.error);
  profile=normalizeProfile(data.profile);version=data.revision;identity=data.suinsName||'';ready=true;
  paint();onChange(profile);
  if(data.nameStatus==='unavailable')$('collectorLoadStatus').textContent='SuiNS name unavailable right now; your wallet address is shown.';
 }catch{if(current===generation)$('collectorLoadStatus').textContent='Collector profile unavailable right now. Your artwork is still available; refresh to try again.';}
}
function selectionPreview(){
 const selected=['collectorFirst','collectorSecond','collectorThird'].map(id=>$(id).value);
 $('collectorPreview').replaceChildren(...selected.map(id=>trees.find(x=>x.id===id)).filter(Boolean).map(x=>artwork(x)));
}
export function initCollector(){
 $('collectorEdit').addEventListener('click',()=>{
  if(!ready||shared)return;
  $('collectorBioInput').value=profile.bio;$('collectorLayout').value=profile.layout;
  for(const [index,id] of ['collectorAvatarInput','collectorFirst','collectorSecond','collectorThird'].entries()){
   const select=$(id);select.replaceChildren(new Option(index===0?'No avatar':'No artwork selected',''));
   for(const item of trees)select.add(new Option(`${item.name} · ${item.rarity}`,item.id));
   select.value=index===0?profile.avatar:profile.showcase[index-1]||'';
  }
  $('collectorSaveStatus').textContent='';$('collectorSuinsName').value=identity;$('collectorSuinsStatus').textContent='';$('collectorSuinsTx').hidden=true;selectionPreview();$('collectorEditor').showModal();
 });
 for(const id of ['collectorFirst','collectorSecond','collectorThird'])$(id).addEventListener('change',selectionPreview);
 $('collectorSuinsSave').addEventListener('click',async()=>{
  if(!ready||shared)return;
  const owner=activeOwner,current=generation,avatar=$('collectorAvatarInput').value,name=$('collectorSuinsName').value;
  if(!trees.some(x=>x.id===avatar)){$('collectorSuinsStatus').textContent='Choose an owned NFTree in the avatar selector first.';return;}
  const button=$('collectorSuinsSave');button.disabled=true;$('collectorSuinsTx').hidden=true;
  $('collectorSuinsStatus').textContent='Checking name and NFTree ownership before opening your wallet…';
  try{
   const result=await window.NFTreeSetSuinsAvatar(owner,name,avatar);
   if(current!==generation)return;
   $('collectorSuinsTx').href='https://suiscan.xyz/mainnet/tx/'+encodeURIComponent(result.digest);$('collectorSuinsTx').hidden=false;
   $('collectorSuinsStatus').textContent=result.confirmed?'SuiNS avatar updated. Other apps may take a little time to refresh.':'Transaction submitted. Check its status before trying again.';
  }catch(error){if(current===generation)$('collectorSuinsStatus').textContent=error.message||'Avatar update was not completed.';}
  finally{button.disabled=false;}
 });
 $('collectorCancel').addEventListener('click',()=>$('collectorEditor').close());
 $('collectorForm').addEventListener('submit',async event=>{
  event.preventDefault();if(!ready||shared)return;
  const owner=activeOwner,current=generation;const button=$('collectorSave');button.disabled=true;
  try{
   const next=normalizeProfile({bio:$('collectorBioInput').value,avatar:$('collectorAvatarInput').value,showcase:['collectorFirst','collectorSecond','collectorThird'].map(id=>$(id).value).filter(Boolean),layout:$('collectorLayout').value});
   const input={owner,profile:next,revision:version,issuedAt:Date.now()};
   $('collectorSaveStatus').textContent='Approve the profile message in your wallet. No fee or transaction.';
   const signed=await window.NFTreeSignCollectorProfile(owner,profileMessage(input));
   if(current!==generation||owner!==activeOwner)return;
   $('collectorSaveStatus').textContent='Verifying ownership and publishing your profile…';
   const response=await fetch('/api/nftree-collector',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...input,signature:signed.signature})});
   const data=await response.json();if(current!==generation)return;
   if(!response.ok)throw Error(data.error||'Could not publish profile.');
   profile=normalizeProfile(data.profile);version=data.revision;paint();onChange(profile);$('collectorEditor').close();$('collectorLoadStatus').textContent='Profile published. Visitors to your gallery will see your showcase.';
  }catch(error){if(current===generation)$('collectorSaveStatus').textContent=error.message||'Profile was not published. Please try again.';}
  finally{button.disabled=false;}
 });
}
