import {validRanking} from '/marketplace/holder-policy.js';
import { artwork } from '/grove-media.js';
import { galleryLink } from '/grove-sharing.js';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
async function load(){
 $('holdersRetry').hidden=true;
 try {
  const response=await fetch('/data/nftree-holders.json',{cache:'no-cache'});
  if(!response.ok)throw Error();
  const data=await response.json();
  if(!validRanking(data))throw Error();
  const cards=data.holders.map(holder=>{
   const link=el('a','','holder-card');link.href=galleryLink(holder.owner);link.setAttribute('aria-label',`View NFTree collection for ${holder.suinsName || holder.owner}`);
   const identity=el('div','','holder-identity');
   identity.append(el('strong',holder.suinsName||`${holder.owner.slice(0,8)}…${holder.owner.slice(-6)}`));
   if(holder.suinsName) identity.append(el('small',`${holder.owner.slice(0,8)}…${holder.owner.slice(-6)} · SuiNS`));
   const heading=el('div','','holder-heading');heading.append(el('span',`#${holder.rank}`,'holder-rank'),identity,el('span',`${holder.count.toLocaleString()} NFTrees`,'holder-count'));
   const previews=el('div','','holder-previews');
   for(const item of holder.previews||[])previews.append(artwork(item));
   if(!previews.childElementCount)previews.append(el('p','Open this collection to explore its artwork.'));
   link.append(heading,previews,el('span','View collection →','holder-open'));return link;
  });
  $('holdersList').replaceChildren(...cards);
  cards.forEach((card,index)=>{
   const holderOwner=data.holders[index].owner;
   fetch('/.netlify/functions/tree-members?owner='+data.holders[index].owner+'&brief=1')
    .then(r=>r.ok?r.json():null).then(data=>{
     if(!data?.member)return;
     const profile=el('a','TREE member · '+data.member.nickname+(data.member.founding?' · Founding Member':''),'grove-community');
     profile.href='https://tree-token.xyz/community/?member='+holderOwner;
     profile.setAttribute('aria-label','View TREE profile for '+data.member.nickname);
     const group=el('div','','holder-member');
     card.replaceWith(group);group.append(card,profile);
    }).catch(()=>{});
  });
  // Keep the rankings available even if SuiNS is offline.
  fetch('/.netlify/functions/tree-community').then(r=>r.ok?r.json():null).then(directory=>{
   if(!directory)return;
   const names=new Map(directory.members.filter(m=>m.address).map(m=>[m.address,m.name]));
   cards.forEach((card,index)=>{
    const name=names.get(data.holders[index].owner);
    if(name)card.querySelector('.holder-identity').append(el('small','✓ '+name,'grove-community'));
   });
  }).catch(()=>{});
  $('holdersStatus').textContent=`${data.circulating.toLocaleString()} NFTrees · ${data.totalHolders.toLocaleString()} community wallets · ${new Date(data.snapshotTime).toLocaleString()}`;
  const namesUnavailable=data.holders.some(h=>h.nameStatus==='unavailable');
  const stale=Date.now()-Date.parse(data.snapshotTime)>3*60*60*1000;
  $('holdersWarning').hidden=!stale&&!data.unresolvedCount&&!namesUnavailable;
  $('holdersWarning').textContent=[stale?'These rankings reflect the last ownership check. Open a collection to see its current holdings.':'',namesUnavailable?'Some SuiNS names could not be checked; wallet addresses are shown instead.':'',data.unresolvedCount?`${data.unresolvedCount.toLocaleString()} NFTrees have unresolved custody and are not included in ranked counts.`:''].filter(Boolean).join(' ');
  $('holdersCoverage').textContent=`At Sui checkpoint ${data.checkpoint}, ${data.totalNFTrees.toLocaleString()} individually held NFTrees included ${data.excludedCount.toLocaleString()} in excluded wallets. Pool inventory and wrapped marketplace listings are counted separately.`;
  $('holdersExclusions').style.overflowWrap='anywhere';
 $('holdersExclusions').textContent=`Excluded addresses · ${(data.excludedWallets||[]).join(', ')}`;
 }catch{$('holdersStatus').textContent='The holders snapshot is temporarily unavailable. Please try again.';$('holdersRetry').hidden=false;}
}
if(document.documentElement.classList.contains('holders-route')){
 const skip=document.querySelector('.skip-link');if(skip){skip.href='#nftreeHolders';skip.textContent='Skip to Top 10 holders';}
 $('holdersRetry').addEventListener('click',load);load();
}
