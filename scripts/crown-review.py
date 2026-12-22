"""NFTree.net overlay. No wallet provider or paid operations."""
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
from pathlib import Path
import os
wallet='0x0242a5228d8b5cb036ef60555a0b5ddc337bec6bf233381a2daba0d11a4004c5'
other='0x'+'a'*64
mode='empty'
blocked=[]
def gate(r):
 q=r.request
 path=urlsplit(q.url).path
 if q.method=='GET' and q.url.startswith('https://nftree.net/'):
  if path in ('/mint','/mint/'):return r.fulfill(path='public/index.html',content_type='text/html')
  if path=='/app.js':
   # In-memory only. No wallet SDK is called by the simulated purchase.
   fixture="""
   window.reviewFixture=(buyer)=>{
     state.connectedAddress=buyer;
     state.connectedWallet='Rehearsal';
     state.referralCode='';
     state.salePoolStatus={mintPriceMist:'25000000000',pools:[{poolId:'fixture',count:1}]};
     getActiveSigningState=()=>({displayConnected:true,signingReady:true,signingAccountAddress:buyer,signingWalletName:'Rehearsal'});
     currentBalanceState=()=>({balanceStatus:'ready'});
     mintReadiness=()=>({ready:true});
     getWalletModule=()=>({trackPoolSales:false,mintWithConnectedWallet:async()=>({digest:'fixture',walletName:'Rehearsal'})});
     loadSalePools=async()=>{};
     refreshConnectedBalance=()=>{};
     renderWalletState();
     window.completedFixture=mintConnectedWallet();
   };
   """
   return r.fulfill(body=Path('public/app.js').read_text()+fixture,content_type='text/javascript')
  if path in ['/home-nav.js','/home-nav.css','/marketplace/referral-panel.js','/marketplace/link-tools.js','/marketplace/port-feed.js','/marketplace/crown.js','/marketplace/crown-reader.js','/marketplace/pool-mint.css']:
   return r.fulfill(path='public'+path,content_type='text/css' if path.endswith('.css') else 'text/javascript')
  return r.continue_()
 if q.url=='https://graphql.mainnet.sui.io/graphql' and q.method=='POST':
  body=q.post_data_json
  if body['query'].startswith(('query OwnedObjects','query KioskFields','query KioskItemTypes')):
   if mode=='live':return r.continue_()
   if mode=='offline':return r.fulfill(status=503,body='')
   if mode=='kiosk':
    if body['query'].startswith('query KioskItemTypes'):return r.fulfill(json={'data':{'o0':{'asMoveObject':{'contents':{'type':{'repr':typ}}}}}})
    if body['query'].startswith('query KioskFields'):return r.fulfill(json={'data':{'object':{'dynamicFields':{'pageInfo':{'hasNextPage':False},'nodes':[{'name':{'type':{'repr':'0x2::kiosk::Item'},'json':{'id':'0x1'}}}]}}}})
   nodes=[]
   if mode=='kiosk' and body['variables']['type'].endswith('OwnerCap'):nodes=[{'address':'0x2','asMoveObject':{'contents':{'json':{'for':'0x3'}}}}]
   return r.fulfill(json={'data':{'objects':{'pageInfo':{'hasNextPage':False},'nodes':nodes}}})
  if body['query'].startswith('query PausedListing'):return r.continue_()
 if q.method=='POST' and 'executeTransaction' in (q.post_data or ''):blocked.append(path)
 return r.abort()
typ='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',env={**os.environ,'HOME':os.getenv('NFTREE_BROWSER_HOME',os.environ['HOME'])},args=['--no-sandbox'])
 p=b.new_page(service_workers='block')
 p.set_default_timeout(12000)
 p.on('pageerror',lambda e:print('Page error',str(e)[:120]))
 p.route('**/*',gate)
 p.goto('https://nftree.net/mint#mint',wait_until='domcontentloaded')
 assert p.url.startswith('https://nftree.net/')
 p.locator('#crown').wait_for()
 def emit(event,address):
  p.evaluate("([event,address])=>window.dispatchEvent(new CustomEvent('nftree:'+event,{detail:{buyer:address,accountAddress:address}}))",[event,address])
 def wait(s):p.locator('#crownStatus').filter(has_text=s).wait_for()
 button=p.locator('#crownCheck')
 assert not button.is_visible()
 p.wait_for_function('!!window.reviewFixture')
 p.wait_for_function("()=>document.querySelector('#mintContractStatus').textContent.includes('Pool 1 ready')")
 p.evaluate('buyer=>window.reviewFixture(buyer)',wallet)
 p.locator('#poolContinue').click()
 p.evaluate('window.completedFixture')
 assert 'Mint succeeded' in p.locator('#mintContractStatus').text_content(),p.locator('#mintContractStatus').text_content()
 wait('No original NFTree')
 mode='live'
 button.click()
 wait('Ownership confirmed')
 print('PASS pending to live holder')
 link=p.locator('#crownPreview')
 assert link.get_attribute('href')=='https://tree-token.xyz/play/canopy-crown-89/'
 for w in [320,390,1440]:
  p.set_viewport_size({'width':w,'height':880})
  assert p.locator('#crown').evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1')
  assert '5 USDC entry' in p.locator('#crown').text_content()
  print('PASS width',w)
 mode='offline'
 button.click()
 wait('unavailable')
 mode='kiosk'
 button.click()
 wait('Ownership confirmed')
 emit('account',other)
 emit('mint-complete',wallet)
 wait('Check this wallet')
 button.click()
 emit('account',None)
 wait('Already own')
 assert not button.is_visible() and not blocked
 assert p.evaluate("async()=> (await (await import('/marketplace/paused-listing.js')).pausedListing()).previewOnly")
 print('PASS kiosk, outage, changed wallet, disconnect, paused #2501')
