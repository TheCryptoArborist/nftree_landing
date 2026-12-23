"""Intercept only staged assets and fixture referrals on NFTree.net. No wallet or write calls."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from hashlib import sha256
from urllib.parse import urlsplit
import os,json,tempfile,subprocess
site='https://nftree.net'
out=Path(os.getenv('SHOP_RESULTS','../outputs/release2'))
tmp=tempfile.TemporaryDirectory()
bundle=Path(tmp.name)/'pilot.js'
subprocess.run(['node','--input-type=module','-e',"""
import {build} from 'vite';
await build({configFile:false,publicDir:false,build:{minify:false,outDir:process.argv[1],emptyOutDir:false,lib:{entry:'scripts/checkout-checks/automatic-rehearsal.js',name:'Pilot',formats:['es'],fileName:()=> 'pilot.js'}}});
""",tmp.name],check=True)
out.mkdir(exist_ok=True,parents=True)
def code(w):return sha256(('nftree.net/mainnet/affiliate/v1/'+w).encode()).hexdigest()
first,second=['0x'+c*64 for c in 'ab']
mock='0x'+'c'*64
codes={code(w):w for w in [first,second,mock]}
blocked=[];errors=[]
pipe=subprocess.Popen(['node','scripts/checkout-checks/quote-fixture.mjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
pins=json.loads(pipe.stdout.readline())
def guard(r):
 auth=bool(os.getenv('NFTREE_TEST_SOCKET')) and r.request.url==site+'/.netlify/functions/nftree-wallet-session'
 wallet=r.request.headers.get('x-nftree-wallet','')
 protected=wallet and wallet!=mock and r.request.url in (site+'/.netlify/functions/nftree-quote',site+'/.netlify/functions/nftree-pool-review')
 if auth or protected or r.request.url in (site+'/.netlify/functions/nftree-quote',site+'/.netlify/functions/fixture-pool'):
  q=r.request
  assert q.method=='POST'
  print(json.dumps(dict(auth=auth,protected=bool(protected),wallet=wallet,url=q.url,cookie=q.all_headers().get('cookie','') if auth or protected else '',isPool=q.url.endswith("fixture-pool"),body=q.post_data,mode=mode,origin=q.headers.get('origin'))),file=pipe.stdin,flush=True)
  line=pipe.stdout.readline()
  if not line:return r.abort()
  reply=json.loads(line)
  assert 'no-store' in reply['headers']['cache-control']
  return r.fulfill(**reply)
 q=r.request;u=urlsplit(q.url)
 if q.method=='GET' and u.hostname=='nftree.net':
  if u.path in ('/assets/mark-v1.webp','/assets/ring-v1.webp','/assets/receipt-v1.webp','/assets/ring-preview-v1.mp4'):
   return r.fulfill(path='public'+u.path)
  if u.path in ['/','/mint','/mint/']:
   return r.fulfill(body=Path('public/index.html').read_text().replace('/marketplace/referral-panel.js?v=8','/marketplace/referral-panel.js?v=10'),content_type='text/html')
  if u.path=='/app.js':return r.fulfill(path='public/app.js')
  if u.path=='/marketplace/shop-test.js':return r.fulfill(path=bundle,content_type='application/javascript')
  if u.path.startswith('/marketplace/') and (bundle.parent/Path(u.path).name).is_file():return r.fulfill(path=bundle.parent/Path(u.path).name,content_type='application/javascript')
  f=Path('public'+u.path)
  if u.path.startswith('/r/'):f=Path('public/marketplace/referral-entry.html')
  if f.is_dir():f=f/'index.html'
  if u.path in ['/home-nav.css','/home-nav.js']:return r.fulfill(path=f)
  if u.path=='/assets/nftree-wallet-mint.js':
   return r.fulfill(content_type='application/javascript',body="""window.NFTreeWalletMint={availableWalletNames:()=>['Slush'],connectWallet:async()=>({walletName:'Slush',account:'0x'+'c'.repeat(64)}),onConnectedWalletChange:()=>()=>{}}""")
  if u.path.startswith(('/marketplace/','/r/')) and f.is_file():return r.fulfill(path=f)
  return r.continue_()
 if q.resource_type=='image' and '/ipfs/' in q.url and q.url.endswith('/2501.jpg'):return r.continue_()
 if q.method=='POST' and q.url=='https://graphql.mainnet.sui.io/graphql' and q.post_data_json['query'].startswith('query PausedListing') and 'mutation' not in q.post_data:return r.continue_()
 if q.method=='POST' and q.url==site+'/.netlify/functions/nftree-partners':
  t=q.post_data_json
  if t.get('action')=='official':return r.continue_()
  if t['action']=='nameInfo' and t['code']==code(mock):return r.fulfill(json=dict(network='sui:mainnet',name='cryptoarborist',code=t['code']))
  if t['action']=='nameInfo' and t['code']==code(second):return r.fulfill(json=dict(network='sui:mainnet',name=None,code=t['code']))
  if t['action']=='resolveName':return r.fulfill(json=dict(name=t['name'],network='sui:mainnet',code=code(mock if mode=='self' else first)))
  if t['action'] in ['open','resolve']:
   if t['code']=='e'*64:return r.fulfill(status=503,json=dict(error='Service unavailable'))
   if t['code'] not in codes:return r.fulfill(status=404,json=dict(error='Unknown referral link.'))
   return r.fulfill(json=dict(network='sui:mainnet',recipient=codes[t['code']]))
 if q.method!='GET':blocked.append((q.url,t.get('action') if u.path.endswith('nftree-partners') else 'other'))
 return r.abort()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',env={**os.environ,'HOME':os.getenv('SHOP_BROWSER_HOME',os.environ['HOME'])},args=['--no-sandbox'])
 p=b.new_page(service_workers='block',viewport={'width':390,'height':900})
 p.set_default_timeout(12000)
 p.on('pageerror',lambda e:(print('PAGE',e),errors.append(str(e)[:100])))
 p.route('**/*',guard)
 p.add_init_script("window.addEventListener('nftree:account',e=>window.testBuyer=e.detail?.accountAddress)")
 def login_panel(source):
  p.evaluate("async args=> (await import('/marketplace/shop-test.js')).signInPanel(...args)",[pins,source,code(first)])
  p.get_by_role('button',name='Sign in with Slush',exact=True).click()
  p.wait_for_function("document.body.innerText.includes('Wallet verified for this review')||document.body.innerText.includes('Review unavailable.')")
  assert 'Wallet verified for this review' in p.inner_text('body'),p.inner_text('body')[-500:]
  assert p.locator('#actions button:disabled' if source=='official' else '#poolContinue:disabled').count()
  assert first in p.inner_text('dialog[open]')
  p.get_by_role('button',name='Sign out',exact=True).click()
  p.get_by_text('Signed out.',exact=True).wait_for()
  print('PASS Slush Wallet Standard sign-in, authenticated review, sign-out',source)
 def load(path,expect):
  p.goto(site+path,wait_until='domcontentloaded')
  if path.startswith('/r/'):p.wait_for_url(lambda url:urlsplit(url).path=='/',wait_until='domcontentloaded')
  p.wait_for_selector("#shopInvite",state="attached")
  p.wait_for_function("async s=>(await import('/marketplace/referral-panel.js?v=10')).shopping.state===s",arg=expect)
  print(path[:30],expect)
 def detail():
  p.locator('#grid .card').first.click()
  assert '25 SUI' in p.inner_text('#summary')
  assert p.locator('#actions button:disabled').count()==1
  assert 'opening soon' in p.inner_text('#channel').lower()
 def close():p.locator('#detail .close').click()
 results={}
 mode='referred'
 def switch(address,state):
  p.wait_for_load_state('load')
  p.evaluate("w=>window.dispatchEvent(new CustomEvent('nftree:account',{detail:{walletName:'Fixture',accountAddress:w}}))",address)
  p.wait_for_function("async ([w,s])=>{const a=(await import('/marketplace/referral-panel.js?v=10')).shopping;return a.wallet===w&&a.state===s}",arg=[address,state])
 # The buyer may navigate before the referral bundle is available.
 def late(r):r.fulfill(body='',content_type='application/javascript')
 p.route('**/referral-panel.js*',late)
 p.goto(site+'/?via='+code(first),wait_until='domcontentloaded')
 p.unroute('**/referral-panel.js*',late)
 p.click('#heroMintNowButton')
 p.wait_for_selector('#shopInvite')
 assert p.evaluate("localStorage.getItem('nftree:invite:v1:pending')")==code(first)
 p.evaluate('localStorage.clear()')
 print('PASS fast navigation')
 load('/?via='+code(first),'saved')
 load('/?via='+code(second),'saved')
 p.click('#heroMintNowButton')
 p.wait_for_url('**/mint#mint')
 p.wait_for_selector('#shopInvite')
 switch(mock,'saved')
 assert p.evaluate("async w=>(await import('/marketplace/referral-panel.js?v=10')).checkoutInvite(w)",mock)==code(first)
 switch(second,'none')
 assert p.evaluate("async w=>(await import('/marketplace/referral-panel.js?v=10')).checkoutInvite(w)",second)==None
 switch(mock,'saved')
 load('/','none')
 switch(mock,'saved')
 assert p.evaluate("async w=>(await import('/marketplace/referral-panel.js?v=10')).checkoutInvite(w)",mock)==code(first)
 p.evaluate('localStorage.clear()')
 load('/?via='+'e'*64,'unavailable')
 switch(mock,'unavailable')
 assert p.evaluate("async w=>{const m=await import('/marketplace/referral-panel.js?v=10');try{m.checkoutInvite(w);return false}catch{return true}}",mock)
 p.evaluate('localStorage.clear()')
 print('PASS first invite, mint navigation, wallet separation, return, outage')
 for mode,path,expected in [('referred','/r/cryptoarborist',first),('permanent','/r/cryptoarborist',second),('direct','/marketplace/',None),('self','/r/cryptoarborist',None)]:
  load(path if mode!='direct' else '/', 'saved' if expected or mode=='self' else 'none')
  p.click('.shop-doors a[href*="official"]')
  p.locator('#grid .card').first.wait_for()
  p.wait_for_function('!!window.NFTreeWalletMint')
  p.click('#wallet');p.locator('#choices button').first.click()
  p.wait_for_function("async()=>window.testBuyer && (await import('/marketplace/referral-panel.js?v=10')).shopping.state!=='checking'")
  detail()
  result=p.evaluate("""async pins=>{
   const panel=await import('/marketplace/referral-panel.js?v=10')
   return (await import('/marketplace/shop-test.js')).run(pins,window.testBuyer,panel)
  }""",pins)
  assert result['recipient']==expected and result['split']['referral']==('1000000000' if expected else '0')
  assert "if eligible" not in p.inner_text("#summary") and "25 SUI" in p.inner_text("#summary")
  assert (expected or 'Direct purchase') in p.inner_text('#result')
  assert p.locator('#actions button:disabled').count()==1
  p.locator('#detail').screenshot(path=out/(mode+'.png'))
  results[mode]=result
  if mode=='referred':
   assert p.evaluate("async()=> (await import('/marketplace/pool-capture.js')).trackPoolSales===false")
   assert p.evaluate("async()=> (await (await import('/marketplace/paused-listing.js')).pausedListing()).previewOnly")
   print('PASS #2501 custody, paused listing, disabled pool capture')
  if mode=='referred' and os.getenv('NFTREE_TEST_SOCKET'):login_panel('official')
  print(mode,result)
  close()
  p.goto(site+'/',wait_until='domcontentloaded')
  p.evaluate("""async()=>{await import('/marketplace/referral-panel.js?v=10');
    window.dispatchEvent(new CustomEvent('nftree:account',{detail:{accountAddress:'0x'+'c'.repeat(64),walletName:'Fixture'}}))}""")
  p.wait_for_function("""async()=>['saved','none','self'].includes((await import('/marketplace/referral-panel.js?v=10')).shopping.state)""")
  pool=p.evaluate("""async()=> (await import('/marketplace/shop-test.js')).runPool(await import('/marketplace/referral-panel.js?v=10'),window.testBuyer)""")
  assert pool['recipient']==expected and pool['split']==result['split']
  assert p.locator('#poolContinue').is_disabled()
  p.locator('#poolReview').screenshot(path=out/('pool-'+mode+'.png'))
  results['pool-'+mode]=pool
  print('pool',mode,pool)
  if mode=='referred' and os.getenv('NFTREE_TEST_SOCKET'):
   login_panel('original-pool')
   print('Browser auth',p.evaluate("async()=> (await import('/marketplace/shop-test.js')).browserLogin()"))
  p.evaluate('localStorage.clear()')
 for mode in ['paused','rotated','pending','limited','missing','anonymous','extra','pauseDuringQuote','advanceDuringQuote','rotateDuringQuote','revisionDuringQuote','bindingDuringQuote','pendingDuringQuote']:
  status=p.evaluate("""async mode=>(await fetch('/.netlify/functions/nftree-quote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(mode==='extra'?{invite:null,price:1}:{invite:null})})).status""",mode)
  assert status==409,mode
  results[mode]='refused'
 assert not blocked and not errors,(blocked,errors)
 (out/'results.json').write_text(json.dumps(results,indent=2))
 print('PASS browser checks')
pipe.stdin.close()
assert pipe.wait(timeout=5)==0
