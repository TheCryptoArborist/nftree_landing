(()=>{
 const main=document.querySelector('main'), input=document.querySelector('input');
 const data=document.querySelector('#payload').content.textContent;
 if(top!==self||location.origin!=='https://nftree.net'||location.pathname!=='/wallet-check/'||!isSecureContext||!data){
   main.textContent='Wallet check unavailable.';return;
 }
 const button=document.querySelector('button');
 button.disabled=false;
 button.onclick=async()=>{
   button.disabled=true;
   const value=input.value.trim();
   input.value='';
   try{
     if(!/^[a-f0-9]{64}$/.test(value))throw Error();
     const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0));
     const raw=Uint8Array.from(value.match(/../g),x=>parseInt(x,16));
     const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
     const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));
     const {html,source}=JSON.parse(new TextDecoder().decode(plain));
     main.innerHTML=html;
     const script=document.createElement('script');
     script.textContent=source;
     document.body.append(script);
   }catch{
     button.disabled=false;
     document.querySelector('output').textContent='Unable to unlock this check.';
   }
 };
})();
