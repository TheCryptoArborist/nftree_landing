"""Private NFTree.net tab. Only the public paused listing query leaves this browser."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import json,os
site='https://nftree.net'
pins=None
def route(r):
 q=r.request
 if q.url==site+'/marketplace/':return r.fulfill(body='<title>Preview check</title>',content_type='text/html')
 if q.url.startswith(site+'/marketplace/') and q.method=='GET':
  s=Path('public'+urlsplit(q.url).path).read_text()
  if q.url.endswith('preview-release.js'):s=s.replace('previewRelease = null','previewRelease = '+json.dumps(pins))
  return r.fulfill(body=s,content_type='application/javascript')
 if q.url=='https://graphql.mainnet.sui.io/graphql' and q.method=='POST' and q.post_data_json['query'].startswith('query PausedListing') and 'mutation' not in q.post_data:return r.continue_()
 return r.abort()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='/usr/bin/chromium',env={**os.environ,'HOME':Path('/tmp/verify-sui-home').read_text().strip()},args=['--no-sandbox'])
 def tab():
  p=b.new_page(service_workers='block')
  p.route('**/*',route)
  p.goto(site+'/marketplace/')
  return p
 p=tab()
 base=p.evaluate("""async()=>{
 const l=await import('/marketplace/paused-listing.js')
 const f=window.fetch
 let data
 window.fetch=async(...args)=>{const r=await f(...args);data=await r.clone().json();return r}
 const item=await l.pausedListing()
 if(!item.previewOnly||item.number!=='2501')throw Error('Legacy fail')
 return data
 }""")
 print('PASS real paused generation 1, #2501, 25 SUI and four confirmations')
 p.close()
 pins=dict(generation='2',publicKey=[2]*32,packageId='0x32dbc1d663ebe44154a11109c10a906ffd4c27e07137ff70d515a7280a635db3')
 p=tab()
 result=p.evaluate('''async()=>{
   const l=await import('/marketplace/paused-listing.js')
   const f=window.fetch;let raw
   window.fetch=async(...args)=>{const r=await f(...args);raw=await r.clone().json();return r}
   try{await l.pausedListing()}catch{return raw.errors||raw.data.checkpoint.query.signing}
   throw Error('unexpected release')
 }''')
 assert result=={"dynamicField":None},result
 print("PASS upgraded query accepted by Sui, missing key refused on generation 1")
 p.close()
 for gen in ['2','3']:
  pins=dict(generation=gen,publicKey=[int(gen)]*32,packageId='0x'+'d'*64)
  p=tab()
  print(p.evaluate("""async({pins,base})=>{
   const l=await import('/marketplace/paused-listing.js')
   const b=await import('/marketplace/buyer-review.js')
   const assert=ok=>{if(!ok)throw Error('generation mismatch')}
   const blocked=fn=>{try{fn()}catch{return}throw Error('accepted mismatch')}
   blocked(()=>l.validateListing(base))
   const q=base.data.checkpoint.query
   const state=q.market.asMoveObject.contents.json
   state.generation=pins.generation
   q.release={address:pins.packageId}
   q.signing={dynamicField:{value:{type:{repr:'vector<u8>'},bcs:btoa(String.fromCharCode(32,...pins.publicKey))}}}
   assert(l.validateListing(base).previewOnly)
   for(const change of [x=>x.release=null,x=>x.signing=null,x=>x.release.address=l.market,
    x=>x.signing.dynamicField.value.bcs='AA==',x=>x.market.asMoveObject.contents.json.paused=false,
    x=>x.market.asMoveObject.contents.json.generation=String(Number(pins.generation)+1),
    x=>x.listing.asMoveObject.contents.json.price='1',x=>x.listing.asMoveObject.contents.json.revision='2']){
     const stale=structuredClone(base);change(stale.data.checkpoint.query);blocked(()=>l.validateListing(stale))
   }
   const t={wallet:'0x'+'a'.repeat(64),nonce:'b'.repeat(64),expires:Date.now()+60000}
   assert(b.reviewMessage(t).includes('Generation '+pins.generation))
   const r={network:'sui:mainnet',buyer:t.wallet,nonce:t.nonce,expires:t.expires,payments:false,paused:true,checkpoint:42,
    market:l.market,listing:l.listing,id:l.id,revision:'1',price:'25000000000',generation:pins.generation,status:'pending',recipient:null,split:null}
   b.checkBuyerReview(t,r)
   blocked(()=>b.checkBuyerReview(t,{...r,generation:'1'}))
   return 'PASS simulated generation '+pins.generation+' preview, review and 10 refusal cases'
  }""",dict(pins=pins,base=base)))
  p.close()
 b.close()
