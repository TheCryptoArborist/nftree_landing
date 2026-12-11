export const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function selectPreview(items,showcase=[]){const trees=items.filter(x=>x.nftree&&x.image&&!/\.(mp4|webm)(?:[?#]|$)/i.test(x.image));return showcase.map(id=>trees.find(x=>x.id===id)).find(Boolean)||trees[0];}
export function galleryMetadata(html,{title,description,url,image,alt}){
 const tag=(key,value)=>`<meta ${key.startsWith('twitter:')?'name':'property'}="${key}" content="${escapeHtml(value)}" />`;
 const tags=[tag('og:type','website'),tag('og:site_name','NFTree'),tag('og:title',title),tag('og:description',description),tag('og:url',url),tag('twitter:card',image?'summary_large_image':'summary'),tag('twitter:title',title),tag('twitter:description',description)];
 if(image)tags.push(tag('og:image',image),tag('og:image:width','1200'),tag('og:image:height','630'),tag('og:image:alt',alt),tag('twitter:image',image),tag('twitter:image:alt',alt));
 return html.replace(/<title>[\s\S]*?<\/title>/,`<title>${escapeHtml(title)}</title>`).replace(/<meta\s+name="description"[\s\S]*?\/>/,`<meta name="description" content="${escapeHtml(description)}" />`).replace('</head>',tags.join('\n')+'\n</head>');
}
