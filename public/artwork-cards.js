import {drawArtworkCard} from '/card-design.js';
import {artworkLink} from '/social-sharing.js';
import {artwork} from '/grove-media.js';
import {normalizeName} from '/suins-names.js';
import {galleryLink} from '/grove-sharing.js';
const animated=type=>type.startsWith('video/')||type==='image/gif';
const $=id=>document.getElementById(id);
let generation=0,blob=null,downloadUrl='',lastFocus,cardContext,selection=[];
function invalidateCard(){generation++;blob=null;if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl='';$('artworkCardSave').hidden=true;$('artworkCardNativeShare').hidden=true;$('artworkCardPreview').hidden=true;}

async function loadMedia(item,signal){
 const response=await fetch(`/api/nftree-artwork?id=${encodeURIComponent(item.id)}`,{signal});if(!response.ok)throw Error(`${item.name}: artwork could not be downloaded. Try again or choose another NFTree.`);
 const mediaBlob=await response.blob();const url=URL.createObjectURL(mediaBlob),video=mediaBlob.type.startsWith('video/');const media=document.createElement(video?'video':'img');
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error(`${item.name}: artwork took too long to load.`)),15000);
   const finish=fn=>{clearTimeout(timer);fn();};
   media.addEventListener(video?'loadeddata':'load',()=>finish(resolve),{once:true});media.addEventListener('error',()=>finish(()=>reject(Error(`${item.name}: this artwork format cannot be exported.`))),{once:true});
   if(video){media.muted=true;media.preload='auto';media.playsInline=true;}media.src=url;
  });return {media,rarity:response.headers.get('x-nftree-rarity')||'',video:animated(mediaBlob.type),dispose(){if(video)media.pause();media.removeAttribute('src');URL.revokeObjectURL(url);}};
 }catch(error){URL.revokeObjectURL(url);throw error;}
}
export function openArtworkCard({owner,items,name}){
 if(!items.length)return;
 invalidateCard();cardContext={owner,items:items.filter(x=>x.nftree),name};selection=cardContext.items.slice(0,3).map(x=>x.id);
 lastFocus=document.activeElement;$('artworkCardUrl').value=galleryLink(normalizeName(name)||owner);$('artworkCardFormat').value='square';
 $('artworkCardStatus').textContent='Choose your artwork, arrange it, then create your card.';paintPicker();$('artworkCardDialog').showModal();
}
function paintPicker(){
 const choices=cardContext.items.map(item=>{const button=document.createElement('button');button.type='button';button.className='artwork-card-choice';button.setAttribute('aria-pressed',String(selection.includes(item.id)));button.setAttribute('aria-label',item.name);button.append(artwork(item));const caption=document.createElement('span');caption.textContent=(selection.includes(item.id)?`${selection.indexOf(item.id)+1}. `:'')+item.name;button.append(caption);
 button.onclick=()=>{if(selection.includes(item.id))selection=selection.filter(id=>id!==item.id);else if(selection.length<3)selection.push(item.id);else{$('artworkCardStatus').textContent='Remove a selected artwork before adding another. Choose up to three.';return;}invalidateCard();paintPicker();$('artworkCardStatus').textContent='Selection updated. Create your card when ready.';};return button;});
 $('artworkCardChoices').replaceChildren(...choices);
 $('artworkCardOrder').replaceChildren(...selection.map((id,index)=>{const li=document.createElement('li');li.append(document.createTextNode(cardContext.items.find(x=>x.id===id).name+' '));for(const [label,offset] of [['Move earlier',-1],['Move later',1]]){const button=document.createElement('button');button.type='button';button.textContent=offset<0?'↑':'↓';button.setAttribute('aria-label',label);button.disabled=index+offset<0||index+offset>=selection.length;button.onclick=()=>{[selection[index],selection[index+offset]]=[selection[index+offset],selection[index]];invalidateCard();paintPicker();};li.append(button);}return li;}));
 $('artworkCardGenerate').disabled=!selection.length;
}
async function renderArtworkCard(){
 const {owner,name,items}=cardContext,selected=selection.map(id=>items.find(x=>x.id===id));if(!selected.length)return;
 invalidateCard();const current=generation,portrait=$('artworkCardFormat').value==='portrait';
 $('artworkCardStatus').textContent='Preparing your card from the original NFT artwork…';
 const media=[];
 try{
  for(const item of selected)media.push(await loadMedia(item,AbortSignal.timeout(22000)));
  if(current!==generation)return;
  const canvas=$('artworkCardPreview');drawArtworkCard(canvas,{selected,media,owner,name,portrait});
  const nextBlob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!nextBlob)throw Error('Your browser could not create this image.');
  if(current!==generation)return;
  blob=nextBlob;if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(blob);
  $('artworkCardSave').href=downloadUrl;$('artworkCardSave').download=selected.length===1?'my-nftree-artwork.png':'my-nftrees-collection.png';$('artworkCardSave').hidden=false;
  $('artworkCardUrl').value=selected.length===1?artworkLink(owner,selected[0].id):galleryLink(normalizeName(name)||owner);$('artworkCardPreview').hidden=false;
  $('artworkCardNativeShare').hidden=!navigator.canShare?.({files:[new File([blob],'nftrees.png',{type:'image/png'})]});
  $('artworkCardStatus').textContent='Your artwork is preserved in full—no cropping or replacements. Download the card and include your collection link in the post.';
 }catch(error){if(current===generation)$('artworkCardStatus').textContent=error.message||'Could not create the card. Please try again.';}
 finally{media.forEach(x=>x.dispose());}
}
export function initArtworkCards(){
 $('artworkCardGenerate').addEventListener('click',renderArtworkCard);
 $('artworkCardFormat').addEventListener('change',()=>{invalidateCard();$('artworkCardStatus').textContent='Format changed. Create your card to preview it.';});
 $('artworkCardClose').addEventListener('click',()=>$('artworkCardDialog').close());
 $('artworkCardDialog').addEventListener('close',()=>{generation++;blob=null;if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl='';lastFocus?.isConnected&&lastFocus.focus();});
 $('artworkCardCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('artworkCardUrl').value);$('artworkCardStatus').textContent='Collection link copied.';}catch{$('artworkCardUrl').focus();$('artworkCardUrl').select();$('artworkCardStatus').textContent='Select and copy the collection link.';}});
 $('artworkCardNativeShare').addEventListener('click',async()=>{if(!blob)return;try{await navigator.share({files:[new File([blob],'nftrees.png',{type:'image/png'})],title:'My NFTrees',text:$('artworkCardUrl').value});}catch(error){if(error.name!=='AbortError')$('artworkCardStatus').textContent='Use Download PNG and copy the collection link instead.';}});
}
