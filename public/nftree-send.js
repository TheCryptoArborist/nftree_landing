import {artwork} from '/grove-media.js';
import {rarityStyle} from '/card-design.js';
const $=id=>document.getElementById(id);let generation=0,context=null,review=null,busy=false,submitted=false;
function controls(){ $('nftreeSendRecipient').disabled=busy||submitted;$('nftreeSendReview').disabled=busy||submitted;$('nftreeSendConfirm').disabled=busy||submitted||!review||!$('nftreeSendCheck').checked;$('nftreeSendClose').disabled=busy; }
function invalidate(){review=null;$('nftreeSendCheck').checked=false;$('nftreeSendReviewPanel').hidden=true;controls();}
export function resetSend(){generation++;context=null;review=null;busy=false;submitted=false;if($('nftreeSendDialog').open)$('nftreeSendDialog').close();}
export function openSend({owner,item,onConfirmed}){
 resetSend();context={owner,item,onConfirmed};$('nftreeSendArt').replaceChildren(artwork(item,true));$('nftreeSendName').textContent=item.name;$('nftreeSendRarity').textContent=rarityStyle(item.rarity)?.label||'';$('nftreeSendRecipient').value='';$('nftreeSendStatus').textContent='Enter the recipient, then review the full address before opening your wallet.';$('nftreeSendReceipt').hidden=true;invalidate();$('nftreeSendDialog').showModal();$('nftreeSendRecipient').focus();
}
export function initSend(){
 $('nftreeSendClose').addEventListener('click',()=>$('nftreeSendDialog').close());$('nftreeSendDialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 $('nftreeSendDialog').addEventListener('close',()=>{generation++;review=null;});
 $('nftreeSendRecipient').addEventListener('input',invalidate);$('nftreeSendCheck').addEventListener('change',controls);
 $('nftreeSendForm').addEventListener('submit',async event=>{
  event.preventDefault();if(busy||submitted||!context)return;
  invalidate();const current=generation;busy=true;controls();$('nftreeSendStatus').textContent='Checking current ownership and resolving the recipient…';
  try{const result=await window.NFTreeReviewTransfer(context.owner,context.item.id,$('nftreeSendRecipient').value);if(current!==generation)return;review=result;$('nftreeSendName').textContent=result.name;$('nftreeSendRarity').textContent=rarityStyle(result.rarity)?.label||'';$('nftreeSendRecipientName').textContent=result.recipientName||'Wallet address';$('nftreeSendAddress').textContent=result.recipient;$('nftreeSendReviewPanel').hidden=false;$('nftreeSendStatus').textContent='Review the artwork and full recipient address. No transfer has been sent.';}
  catch(error){if(current===generation)$('nftreeSendStatus').textContent=error.message||'Could not review the transfer. Try again.';}
  finally{if(current===generation){busy=false;controls();}}
 });
 $('nftreeSendConfirm').addEventListener('click',async()=>{
  if(busy||submitted||!review||!context||!$('nftreeSendCheck').checked)return;
  const current=generation,active=context;busy=true;controls();$('nftreeSendStatus').textContent='Rechecking ownership and recipient, then waiting for your wallet approval…';
  try{const result=await window.NFTreeSendTransfer(active.owner,review);if(current!==generation)return;submitted=true;
   if(result.digest){$('nftreeSendReceipt').href='https://suiscan.xyz/mainnet/tx/'+encodeURIComponent(result.digest);$('nftreeSendReceipt').hidden=false;}
   $('nftreeSendStatus').textContent=result.status==='confirmed'?'NFTree sent successfully. Your gallery is refreshing.':result.status==='failed'?'The transaction failed. Check the receipt for details.':'Transaction submitted; confirmation is still pending. Check the receipt before attempting another transfer.';
   if(result.status==='confirmed')active.onConfirmed();
  }catch(error){if(current===generation){invalidate();$('nftreeSendStatus').textContent=error.message||'Transfer was not confirmed. Check your wallet before trying again.';}}
  finally{if(current===generation){busy=false;controls();}}
 });
}
