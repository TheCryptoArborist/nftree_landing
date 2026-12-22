"""NFTree.net storefront overlay with synthetic signup. Block all network writes."""
import os, hashlib, datetime
from urllib.parse import urlsplit
from pathlib import Path
from playwright.sync_api import sync_playwright
site='https://nftree.net'
wallet='0x'+'c'*64
code=hashlib.sha256(('nftree.net/mainnet/affiliate/v1/'+wallet).encode()).hexdigest()
calls=[]
out=Path('../outputs/shop89')
out.mkdir(exist_ok=True,parents=True)
def guard(r):
 q=r.request
 path=urlsplit(q.url).path
 if not q.url.startswith(site+'/'):return r.abort()
 if q.method=='GET':
  if path=='/assets/nftree-wallet-mint.js':
   return r.fulfill(content_type='text/javascript',body="""window.NFTreeWalletMint={availableWalletNames:()=>['Slush'],connectWallet:async()=>({walletName:'Slush',account:'0x'+'c'.repeat(64)}),onConnectedWalletChange:()=>()=>{},signReferralClaim:async({message})=>{if(!message.includes('Register this wallet'))throw Error('Wrong request');return {signature:'fixture'}}}""")
  if os.getenv('LIVE_STOREFRONT'):return r.continue_()
  if path in ['/','/mint','/mint/']:return r.fulfill(path='public/index.html')
  if path in ['/home-nav.js','/home-nav.css','/app.js','/marketplace/referral-panel.js','/marketplace/link-tools.js']:return r.fulfill(path='public'+path)
  return r.continue_()
 if path=='/.netlify/functions/nftree-partners':
  d=q.post_data_json
  act=d['action']
  if act=='official':return r.abort()
  calls.append(act)
  def reply(**kw):return r.fulfill(json=dict(network='sui:mainnet',**kw))
  if act=='resolve':return r.fulfill(status=404,json=dict(error='Unknown referral link.'))
  if act=='challenge':
   assert d['purpose']=='register' and d['wallet']==wallet
   return reply(purpose='register',wallet=wallet,nonce='d'*64,code=None,recipient=None,expires=(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(seconds=60)).strftime('%Y-%m-%dT%H:%M:%S.000Z'))
  if act=='verify' and d['signature']=='fixture':return reply(affiliate=dict(code=code),binding=None)
  if act=='nameInfo':return reply(code=code,name=None)
 r.abort()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',env={**os.environ,'HOME':os.getenv('NFTREE_BROWSER_HOME',os.environ['HOME'])},args=['--no-sandbox'])
 p=b.new_page(service_workers='block')
 p.set_default_timeout(9000)
 p.on('pageerror',lambda e:print('ERROR',e))
 p.route('**/*',guard)
 p.goto(site+'/',wait_until='domcontentloaded')
 p.wait_for_selector('#createReferral')
 for width in [1440,768,320,390]:
  p.set_viewport_size(dict(width=width,height=860))
  p.wait_for_timeout(250)
  print(width,p.evaluate('[document.documentElement.scrollWidth,document.querySelector(".shop-doors").getBoundingClientRect().bottom]'))
  p.screenshot(path=out/('home-'+str(width)+'.png'))
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert p.locator('.shop-doors a').evaluate_all('els=>els.map(x=>x.getAttribute("href"))')==['/mint#mint','/marketplace/?source=external','/marketplace/?source=official']
  url=p.url
  p.click('.invite-help')
  assert p.locator('#refGuide').is_visible() and p.url==url
  assert p.locator('#refGuide').evaluate('el=>el.scrollWidth<=el.clientWidth+1')
  p.keyboard.press('Escape')
  assert not p.locator('#refGuide').is_visible()
 p.click('#createReferral')
 p.wait_for_selector('#walletPickerModal')
 p.keyboard.press('Escape')
 p.goto(site+'/mint#mint',wait_until='domcontentloaded')
 p.wait_for_selector('#createReferral')
 p.click('.invite-help')
 assert p.url.endswith('/mint#mint')
 p.click('#guideStart')
 p.click('#walletPickerModal .wallet-modal-option')
 p.wait_for_selector('#quickAction:enabled')
 assert 'challenge' not in calls
 p.click('#quickAction')
 p.wait_for_timeout(800)
 print(calls,p.inner_text('#quickNote'))
 assert p.input_value('#quickUrl')==site+'/?via='+code
 p.click('.invite-help')
 assert p.inner_text('#guideStart')=='View my referral tools'
 p.click('#guideStart')
 p.locator('#quickReferral button').filter(has_text='Customize my link').click()
 assert p.locator('#customReferral').is_visible()
 assert calls.count('verify')==1
 print('PASS fixture registration and link customization')
 b.close()
