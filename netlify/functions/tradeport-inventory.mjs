// Read-only Sui mainnet snapshot. Never used to authorize an order.
const chain = '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
const collection = '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const moduleName = '0xff2251ea99230ed1cbe3a347a209352711c6723fcdcd9286e16636e65bb55cab::tradeport_listings::';
const store = '0xf96f9363ac5a64c058bf7140723226804d74c0dab2dd27516fb441a180cd763b';
const listingType = moduleName+'SimpleListing<'+collection+'>';
const framework = '0x'+'2'.padStart(64,'0')+'::';
const idType = framework+'object::ID';
const wrapper = key => framework+'dynamic_field::Field<'+framework+'dynamic_object_field::Wrapper<'+key+'>,'+idType+'>';
const fields = 'address owner{__typename ...on ObjectOwner{address{address}}} asMoveObject{contents{type{repr} json}}';
const owner = o => o?.owner?.__typename==='ObjectOwner' && o.owner.address.address;
const contents = o => o?.asMoveObject?.contents;
const address = x => typeof x==='string' && /^0x[0-9a-f]{64}$/.test(x);
function requireValid(value){ if(!value) throw Error('Incomplete TradePort snapshot'); }

export async function snapshot(signal){
  async function read(query,variables={}){
    const r=await fetch('https://graphql.mainnet.sui.io/graphql',{method:'POST',signal,redirect:'error',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables})});
    requireValid(r.ok);
    const {data,errors}=await r.json();
    requireValid(!errors?.length && data?.chainIdentifier===chain);
    return data.checkpoint;
  }
  const tip=await read('query TradePortTip{chainIdentifier checkpoint{sequenceNumber digest timestamp}}');
  requireValid(Number.isSafeInteger(tip.sequenceNumber) && tip.digest && Math.abs(Date.now()-Date.parse(tip.timestamp))<180000);
  async function at(fields){
    const cp=await read('query TradePortRead($cp:UInt53!){chainIdentifier checkpoint(sequenceNumber:$cp){digest query{'+fields+'}}}',{cp:tip.sequenceNumber});
    requireValid(cp?.digest===tip.digest);
    return cp.query;
  }
  async function pages(fetchPage){
    const rows=[], seen=new Set();
    let after=null;
    for(let i=0;i<40;i++){
      const {nodes,pageInfo}=await fetchPage(JSON.stringify(after));
      requireValid(Array.isArray(nodes) && typeof pageInfo?.hasNextPage==='boolean');
      rows.push(...nodes);
      if(!pageInfo.hasNextPage)return rows;
      after=pageInfo.endCursor;
      requireValid(nodes.length && typeof after==='string' && after && !seen.has(after));
      seen.add(after);
    }
    throw Error('Snapshot too large');
  }
  const offers=await pages(async cursor=>(await at('objects(first:50,after:'+cursor+',filter:{type:"'+listingType+'"}){pageInfo{hasNextPage endCursor} nodes{'+fields+'}}')).objects);
  const objects=new Map();
  async function getObjects(keys){
    const ids=[...new Set(keys)];
    requireValid(ids.every(address));
    let next=0;
    async function worker(){
      while(next<ids.length){
        const batch=ids.slice(next,next+12);
        next+=12;
        const data=await at(batch.map((key,i)=>'o'+i+':object(address:"'+key+'"){'+fields+'}').join(' '));
        batch.forEach((id,i)=>{
          const obj=data['o'+i];
          requireValid(obj?.address===id && contents(obj)?.json?.id===id);
          objects.set(id,obj);
        });
      }
    }
    await Promise.all([worker(),worker(),worker()]);
  }
  const seen=new Set(),kiosks=new Set();
  for(const o of offers){
    const l=contents(o).json;
    requireValid(contents(o).type.repr===listingType && address(o.address) && l.id===o.address && address(l.seller)
      && address(l.nft_id) && !seen.has(l.nft_id) && /^[1-9]\d{0,19}$/.test(l.price));
    seen.add(l.nft_id);
    if(l.type==='1'){
      requireValid(address(l.maybe_seller_kiosk_id));
      kiosks.add(l.maybe_seller_kiosk_id);
    }else requireValid(l.type==='0' && l.maybe_seller_kiosk_id===null);
  }
  await getObjects([store,...seen,...offers.map(owner),...kiosks]);
  requireValid(contents(objects.get(store)).type.repr===moduleName+'Store' && objects.get(store).owner.__typename==='Shared');
  await getObjects([...seen].map(id=>owner(objects.get(id))));
  const prices=new Map();
  for(const id of kiosks){
    requireValid(contents(objects.get(id)).type.repr===framework+'kiosk::Kiosk');
    const rows=await pages(async cursor=>(await at('object(address:"'+id+'"){dynamicFields(first:50,after:'+cursor+'){pageInfo{hasNextPage endCursor} nodes{name{type{repr} json} value{...on MoveValue{json}}}}}')).object.dynamicFields);
    for(const {name,value} of rows){
      if(name.type.repr===framework+'kiosk::Listing' && name.json.is_exclusive===true)
        prices.set(id+name.json.id,value?.json);
    }
  }
  const listings=[];
  for(const offer of offers){
    const l=contents(offer).json, id=l.nft_id, kiosk=l.maybe_seller_kiosk_id;
    const outer=objects.get(owner(offer)), nft=objects.get(id), inner=objects.get(owner(nft));
    const a=contents(outer), b=contents(inner), item=contents(nft).json;
    requireValid(owner(outer)===store && a.type.repr===wrapper(idType) && a.json.name.name===id && a.json.value===l.id);
    if(owner(inner)!==(kiosk||l.id) || b.json.value!==id || contents(nft).type.repr!==collection)continue;
    if(kiosk){
      if(b.type.repr!==wrapper(framework+'kiosk::Item') || b.json.name.name.id!==id || prices.get(kiosk+id)!==l.price)continue;
    }else if(b.type.repr!==wrapper(idType) || b.json.name.name!==id)continue;
    requireValid(/^\d{1,8}$/.test(item.number) && typeof item.rarity==='string');
    listings.push({nftObjectId:id,nftreeNumber:Number(item.number),owner:l.seller,name:'NFTree #'+item.number,
      rarity:item.rarity,imageUrl:item.image_url,priceMist:l.price});
  }
  listings.sort((a,b)=>a.nftreeNumber-b.nftreeNumber);
  return {checkpoint:tip.sequenceNumber,fetchedAt:tip.timestamp,listings};
}

let pending;
export default async function handler(request){
  if(request.method!=='GET')return new Response(null,{status:405});
  try{
    pending??=snapshot(AbortSignal.timeout(42000)).finally(()=>{pending=null});
    return Response.json(await pending,{headers:{'Cache-Control':'no-store','Netlify-CDN-Cache-Control':'public, durable, max-age=300'}});
  }catch{
    return Response.json({error:'Listing check unavailable'},{status:503,headers:{'Cache-Control':'no-store','Netlify-CDN-Cache-Control':'public, durable, max-age=30'}});
  }
}
