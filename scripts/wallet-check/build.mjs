import { build } from 'vite';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const dir='scripts/wallet-check/';
const output='public/wallet-check';
const hash=s=>createHash('sha256').update(s).digest('base64');
const key=process.env.NFTREE_WALLET_CHECK_KEY;
const enabled=process.env.CONTEXT==='production' && process.env.URL?.replace(/\/$/,'')==='https://nftree.net' && !!key;
const [bundle]=await build({configFile:false,envDir:false,publicDir:false,build:{
  write:false,lib:{entry:dir+'check.js',formats:['iife'],name:'SlushCheck'}
}});
const source=bundle.output[0].code;
if(bundle.output.length!==1 || !source.includes('https://nftree.net') ||
 /signAndExecute|executeTransactionBlock|submitTransaction|signAndSend/.test(await readFile(dir+"check.js","utf8")))
 throw Error('Unexpected wallet bundle');
const template=await readFile(dir+'page.html','utf8');
const loader=await readFile(dir+'unlock.js','utf8');
let payload='';
if(enabled){
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Expected a random 32-byte test key in hex');
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
 const content=JSON.stringify({html:await readFile(dir+'review.html','utf8'),source});
 payload=Buffer.concat([iv,cipher.update(content,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
const html=template.replace('LOADER_HASH',hash(loader)).replace('SOURCE_HASH',hash(source))
 .replace('PAYLOAD',payload).replace('LOADER_CODE',()=>loader);
await mkdir(output,{recursive:true});
await writeFile(output+'/index.html',html);
console.log('Wallet check '+(enabled?'sealed':'locked'));
