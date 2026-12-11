export const rarityStyles={common:{label:'Common',color:'#ced7ed'},rare:{label:'Rare',color:'#65baff'},epic:{label:'Epic',color:'#bc8aff'},legendary:{label:'Legendary',color:'#ffcf64'},mythic:{label:'Mythic',color:'#ff80d5'},'one of one':{label:'One of One',color:'#8effdc'}};
export function rarityStyle(value){const key=String(value||'').trim().toLowerCase().replace(/-/g,' ');return Object.hasOwn(rarityStyles,key)?rarityStyles[key]:null;}
function text(ctx,value,x,y,width,size,color,weight=700){ctx.fillStyle=color;ctx.font=`${weight} ${size}px system-ui`;while(ctx.measureText(value).width>width&&size>12)ctx.font=`${weight} ${--size}px system-ui`;ctx.fillText(value,x,y,width);}
function glow(ctx,x,y,r,color){const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'#00000000');ctx.fillStyle=g;ctx.fillRect(0,0,1200,ctx.canvas.height);}
function contain(ctx,image,x,y,w,h){const iw=image.videoWidth||image.naturalWidth,ih=image.videoHeight||image.naturalHeight;if(!iw||!ih)throw Error('Artwork has not loaded.');const scale=Math.min(w/iw,h/ih);ctx.drawImage(image,x+(w-iw*scale)/2,y+(h-ih*scale)/2,iw*scale,ih*scale);}
export function drawArtworkCard(canvas,{selected,media,owner,name,portrait}){
 canvas.width=1200;canvas.height=portrait?1500:1200;const ctx=canvas.getContext('2d'),height=canvas.height;
 ctx.fillStyle='#100b25';ctx.fillRect(0,0,1200,height);glow(ctx,70,height*.55,750,'#006f5966');glow(ctx,1130,180,700,'#7227b477');glow(ctx,1000,height,500,'#008a6055');
 // Fine branch lines and gold sparks frame the art, never cover it.
 ctx.strokeStyle='#6dba9b28';ctx.lineWidth=2;
 for(const side of [0,1200])for(let i=0;i<7;i++){const y=240+i*155;ctx.beginPath();ctx.moveTo(side,y+110);ctx.quadraticCurveTo(side===0?70:1130,y+40,side===0?25:1175,y-30);ctx.stroke();}
 ctx.strokeStyle='#c5a153';ctx.lineWidth=2;ctx.strokeRect(24,24,1152,height-48);
 for(const [x,y] of [[42,42],[1158,42],[42,height-42],[1158,height-42]]){ctx.fillStyle='#ffe2a2';ctx.beginPath();ctx.moveTo(x,y-7);ctx.lineTo(x+4,y);ctx.lineTo(x,y+7);ctx.lineTo(x-4,y);ctx.closePath();ctx.fill();}
 ctx.textAlign='center';const gold=ctx.createLinearGradient(0,55,0,135);gold.addColorStop(0,'#fff3be');gold.addColorStop(.55,'#f5d16d');gold.addColorStop(1,'#aa762d');ctx.save();ctx.shadowColor='#a74dff';ctx.shadowBlur=25;text(ctx,'NFTREES',600,122,1080,82,gold,900);ctx.restore();
 text(ctx,'COLLECTED BY',600,164,1080,15,'#79edbf',800);text(ctx,name||`${owner.slice(0,8)}…${owner.slice(-6)}`,600,201,1050,31,'#fff3d4',750);
 const frames=portrait?(selected.length===1?[{x:150,y:260,w:900,h:900}]:selected.length===2?[{x:60,y:400,w:526,h:650},{x:614,y:400,w:526,h:650}]:[{x:280,y:250,w:640,h:640},{x:230,y:995,w:340,h:340},{x:630,y:995,w:340,h:340}]):selected.length===1?[{x:240,y:250,w:720,h:720}]:selected.length===2?[{x:60,y:340,w:526,h:526},{x:614,y:340,w:526,h:526}]:[{x:60,y:295,w:660,h:660},{x:780,y:250,w:360,h:360},{x:780,y:715,w:360,h:360}];
 // Reserve clear caption and footer space for every frame.
 if(selected.length===3&&!portrait){frames[2]={x:790,y:730,w:330,h:330};frames[1]={x:790,y:260,w:330,h:330};}
 if(selected.length===3&&portrait){frames[1].y=990;frames[2].y=990;frames[1].w=frames[1].h=310;frames[2].w=frames[2].h=310;frames[1].x=260;frames[2].x=630;}
 selected.forEach((item,i)=>{const {x,y,w,h}=frames[i];ctx.save();ctx.shadowColor='#12eb9e';ctx.shadowBlur=i===0?28:14;ctx.fillStyle='#050b16';ctx.fillRect(x,y,w,h);ctx.shadowBlur=0;const frame=ctx.createLinearGradient(x,y,x+w,y+h);frame.addColorStop(0,'#fff1b3');frame.addColorStop(.35,'#9e702f');frame.addColorStop(.65,'#ffdf83');frame.addColorStop(1,'#aa7b37');ctx.strokeStyle=frame;ctx.lineWidth=6;ctx.strokeRect(x,y,w,h);ctx.strokeStyle='#fff0b855';ctx.lineWidth=1;ctx.strokeRect(x+7,y+7,w-14,h-14);contain(ctx,media[i].media,x+12,y+12,w-24,h-24);ctx.restore();
 const title=item.name.replace(/^tree\s*nft\s*/i,'NFTree ');text(ctx,title,x+w/2,y+h+30,w, i===0?27:23,'#fff2ce',800);
 const rarity=rarityStyle(media[i].rarity);if(rarity){const label=rarity.label.toUpperCase(),font=i===0?17:15;ctx.font=`800 ${font}px system-ui`;const bw=Math.min(w,ctx.measureText(label).width+36),bx=x+(w-bw)/2,by=y+h+42;ctx.save();ctx.shadowColor=rarity.color;ctx.shadowBlur=rarity.label==='Mythic'?16:8;ctx.fillStyle='#15112b';ctx.strokeStyle=rarity.color;if(rarity.label==='One of One'){const iridescent=ctx.createLinearGradient(bx,by,bx+bw,by+30);iridescent.addColorStop(0,'#83ffe0');iridescent.addColorStop(.5,'#d5a2ff');iridescent.addColorStop(1,'#ffe1a0');ctx.strokeStyle=iridescent;}ctx.lineWidth=1.5;ctx.beginPath();ctx.roundRect(bx,by,bw,30,15);ctx.fill();ctx.stroke();ctx.shadowBlur=0;text(ctx,label,x+w/2,by+21,bw-12,font,rarity.color,800);ctx.restore();}
 });
 const footerY=height-65;ctx.fillStyle='#5ee5ae';ctx.fillRect(450,footerY-22,300,1);text(ctx,'EXPLORE THE COLLECTION →',600,footerY+7,1080,22,'#ffe09a',850);
 text(ctx,name?`nftree.net/grove/${name}`:'nftree.net/grove',600,height-38,1040,20,'#a4efd2',600);
 if(media.some(x=>x.video))text(ctx,'ANIMATION SHOWN AS A STILL FRAME',600,235,1050,12,'#b9b1ce',600);
}
