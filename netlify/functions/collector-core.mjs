import {emptyProfile,isAddress,normalizeProfile,profileMessage} from '../../public/collector-protocol.js';
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
export function createCollectorHandler({store,verify,loadCollection,resolveName,writable=()=>false,now=Date.now}) {
 return async request=>{
  try {
   if(request.method==='GET'){
    const owner=new URL(request.url).searchParams.get('owner');if(!isAddress(owner))throw fail('A valid wallet address is required.');
    const [record,name]=await Promise.all([store.read(owner),resolveName(owner).catch(()=>({suinsName:null,nameStatus:'unavailable'}))]);
    return json({owner,profile:record?normalizeProfile(record.profile):emptyProfile(),revision:record?.revision||0,...name});
   }
   if(request.method!=='POST')return json({error:'Use GET or POST.'},405);
   if(!writable(request))throw fail('Profile publishing is only available on NFTree.net.',403);
   if(!['https://nftree.net','https://www.nftree.net'].includes(request.headers.get('origin')))throw fail('Publish from NFTree.net.',403);
   if(!request.headers.get('content-type')?.startsWith('application/json'))throw fail('Use JSON.',415);
   if(Number(request.headers.get('content-length'))>8192)throw fail('Profile request too large.',413);
   const reader=request.body?.getReader();if(!reader)throw fail('Missing profile request.');
   const chunks=[];let length=0;
   while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>8192){await reader.cancel();throw fail('Profile request too large.',413);}chunks.push(value);}
   const text=Buffer.concat(chunks).toString('utf8');
   let input;try{input=JSON.parse(text);}catch{throw fail('Invalid profile request.');}
   const {owner,revision,issuedAt,signature}=input;
   let profile,message;try{profile=normalizeProfile(input.profile);message=profileMessage({owner,revision,issuedAt,profile});}catch(error){throw fail(error.message);}
   if(issuedAt>now()+30000||now()-issuedAt>5*60*1000)throw fail('This signature request expired. Please save again.',401);
   if(typeof signature!=='string'||signature.length>4096||!await verify(new TextEncoder().encode(message),signature,owner))throw fail('Wallet signature could not be verified.',401);
   const current=await store.read(owner);
   if((current?.revision||0)!==revision)throw fail('Your profile changed in another session. Refresh before saving.',409);
   const collection=await loadCollection(owner);
   if(collection.warnings?.length)throw fail('Ownership could not be fully checked. Please try again.',503);
   const owned=new Set(collection.items.filter(x=>x.nftree).map(x=>x.id));
   if(!owned.size && (!current || profile.bio || profile.avatar || profile.showcase.length))throw fail('An owned NFTree is required to publish a collector profile.',422);
   if([...profile.showcase,...(profile.avatar?[profile.avatar]:[])].some(id=>!owned.has(id)))throw fail('Choose NFTrees currently owned by this wallet.',422);
   const saved=await store.save(owner,profile,revision);
   if(!saved)throw fail('Your profile changed in another session. Refresh before saving.',409);
   return json({owner,profile,revision:saved.revision});
  }catch(error){return json({error:error.status?error.message:'Collector profiles are temporarily unavailable. Please try again.'},error.status||503);}
 };
}
