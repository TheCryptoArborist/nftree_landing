import {artworkLink} from '/social-sharing.js';
import {artwork} from '/grove-media.js';
import {normalizeName} from '/suins-names.js';
import {galleryLink} from '/grove-sharing.js';
const animated=type=>type.startsWith('video/')||type==='image/gif';
const $=id=>document.getElementById(id);
let generation=0,blob=null,downloadUrl='',lastFocus,cardContext,selection=[];
function invalidateCard(){generation++;blob=null;if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl='';$('artworkCardSave').hidden=true;$('artworkCardNativeShare').hidden=true;$('artworkCardPreview').hidden=true;}

function fit(ctx,image,x,y,w,h){const iw=image.videoWidth||image.naturalWidth,ih=image.videoHeight||image.naturalHeight;if(!iw||!ih)throw Error('Artwork has not loaded.');const scale=Math.min(w/iw,h/ih);ctx.drawImage(image,x+(w-iw*scale)/2,y+(h-ih*scale)/2,iw*scale,ih*scale);}
function label(ctx,text,x,y,max,size=32){ctx.font=`600 ${size}px system-ui`;while(ctx.measureText(text).width>max&&size>13)ctx.font=`600 ${--size}px system-ui`;ctx.fillText(text,x,y,max);}
async function loadMedia(item,signal){
 const response=await fetch(`/api/nftree-artwork?id=${encodeURIComponent(item.id)}`,{signal});if(!response.ok)throw Error(`${item.name}: artwork could not be downloaded. Try again or choose another NFTree.`);
 const mediaBlob=await response.blob();const url=URL.createObjectURL(mediaBlob),video=mediaBlob.type.startsWith('video/');const media=document.createElement(video?'video':'img');
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error(`${item.name}: artwork took too long to load.`)),15000);
   const finish=fn=>{clearTimeout(timer);fn();};
   media.addEventListener(video?'loadeddata':'load',()=>finish(resolve),{once:true});media.addEventListener('error',()=>finish(()=>reject(Error(`${item.name}: this artwork format cannot be exported.`))),{once:true});
   if(video){media.muted=true;media.preload='auto';media.playsInline=true;}media.src=url;
  });return {media,video:animated(mediaBlob.type),dispose(){if(video)media.pause();media.removeAttribute('src');URL.revokeObjectURL(url);}};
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
  const canvas=$('artworkCardPreview');canvas.width=1200;canvas.height=portrait?1500:1200;const ctx=canvas.getContext('2d');
  const background=ctx.createLinearGradient(0,0,1200,1200);background.addColorStop(0,'#102a25');background.addColorStop(1,'#080d18');ctx.fillStyle=background;ctx.fillRect(0,0,1200,canvas.height);
  ctx.strokeStyle='#a9934a';ctx.lineWidth=2;ctx.strokeRect(28,28,1144,canvas.height-56);ctx.textAlign='center';ctx.fillStyle='#94e1c0';label(ctx,'NFTREES • COLLECTOR GALLERY',600,90,1080,25);
  ctx.fillStyle='#ffe292';label(ctx,name||`${owner.slice(0,8)}…${owner.slice(-6)}`,600,152,1050,46);
  ctx.fillStyle='#d8e4df';label(ctx,selected.length===1?selected[0].name:'A collection of NFTree artwork',600,202,1050,28);
  const frames=portrait?(selected.length===1?[{x:120,y:270,w:960,h:960}]:selected.length===2?[{x:60,y:430,w:526,h:650},{x:614,y:430,w:526,h:650}]:[{x:280,y:240,w:640,h:640},{x:230,y:950,w:340,h:340},{x:630,y:950,w:340,h:340}]):selected.length===1?[{x:228,y:240,w:744,h:744}]:selected.length===2?[{x:60,y:350,w:526,h:526},{x:614,y:350,w:526,h:526}]:[{x:60,y:300,w:680,h:680},{x:790,y:250,w:340,h:340},{x:790,y:650,w:340,h:340}];
  selected.forEach((item,i)=>{const {x,y,w,h}=frames[i];ctx.fillStyle='#070e13';ctx.fillRect(x,y,w,h);ctx.strokeStyle='#cfb56a';ctx.lineWidth=5;ctx.strokeRect(x,y,w,h);fit(ctx,media[i].media,x+12,y+12,w-24,h-24);ctx.fillStyle='#f1e7c4';label(ctx,item.name,x+w/2,y+h+32,w,23);});
  ctx.fillStyle='#91c7b2';label(ctx,media.some(x=>x.video)?'Original NFT artwork • Animation shown as a still frame':'Original NFT artwork • Explore the collection',600,canvas.height-126,1080,21);
  ctx.fillStyle='#ffe292';label(ctx,'NFTree.net/grove',600,canvas.height-77,1080,30);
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
