import os,secrets,subprocess
from pathlib import Path
key=secrets.token_hex(32)
target=Path('public/wallet-check/index.html')
locked=target.read_text()
assert '<template id="payload"></template>' in locked
subprocess.run(['node','scripts/wallet-check/build.mjs'],check=True,env={'PATH':os.environ['PATH'],'CONTEXT':'production','URL':'https://nftree.net','NFTREE_WALLET_CHECK_KEY':key})
sealed=target.read_text()
target.write_text(locked)
assert key not in sealed and sealed!=locked and 'Connect Slush' not in sealed
print('PASS default locked and private build sealed')
from playwright.sync_api import sync_playwright
from pathlib import Path
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
 for bad in ['https://fixture.invalid/wallet-check/','https://nftree.net/','https://www.nftree.net/wallet-check/','http://nftree.net/wallet-check/']:
  p=b.new_page()
  p.route('**/*',lambda r:r.fulfill(body=sealed,content_type='text/html') if r.request.url==bad else r.abort())
  p.goto(bad)
  assert 'unavailable' in p.inner_text('main') and not p.locator('button').count()
  p.close()
 print('PASS four disallowed URL cases')
 js=subprocess.check_output(['node_modules/.bin/rolldown','scripts/wallet-check/mock.js','--format','iife'],text=True)
 for case in ['none','success','wrong','tamper','switch','cancel','multiple',
              'overlap','pageHide','stall','stop','decline','different','switchMessage','zkLogin','connectTimeout','txTimeout']:
  p=b.new_page(viewport={'width':390,'height':844},service_workers='block')
  p.set_default_timeout(3500)
  if case!='none':
   p.add_init_script(script=js)
  p.clock.install()
  errors=[]
  p.on('pageerror',lambda err:errors.append(err))
  url='https://nftree.net/wallet-check/'
  seen=[]
  p.on('request',lambda r:seen.append(r.url))
  p.route('**/*',lambda r:r.fulfill(body=sealed,content_type='text/html',headers={'Content-Security-Policy':"frame-ancestors 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"}) if r.request.url==url else r.abort())
  p.goto(url)
  assert not p.locator('#connect').count()
  p.fill('input','0'*64)
  p.click('button')
  p.get_by_text('Unable to unlock this check.').wait_for()
  assert not p.locator('#connect').count()
  p.fill('input',key)
  p.click('button')
  p.wait_for_selector('#connect')
  assert p.evaluate('!window.connected && !window.calls && !window.personalCalls')
  assert p.is_disabled('#personal') and p.is_disabled('#test')
  p.evaluate('(name)=>window.scenario=name',case)
  def status(selector,text):
   p.locator(selector).filter(has_text=text).wait_for()
  def late_reply():
   p.evaluate('async()=>{window.resume();await new Promise(resolve=>setTimeout(resolve,100))}')
  if case=='none':assert p.is_disabled('#connect')
  else:
   p.click('#connect')
   assert p.is_disabled('#personal')
   if case=='connectTimeout':
    p.clock.fast_forward(61000)
    late_reply()
    status('#state','No response')
    assert p.is_enabled('#connect') and p.is_disabled('#empty')
   elif case=='multiple':assert p.is_disabled('#empty')
   else:
    p.check('#empty');assert p.is_disabled('#test')
    p.click('#personal')
    failures={'wrong':'could not be verified','decline':'declined','different':'different data','zkLogin':'cannot verify'}
    if case in ['overlap','pageHide']:
     p.wait_for_function('typeof window.reply1==="function"')
     if case=='overlap':
      p.clock.fast_forward(61000)
      status('#msg','No response')
      p.click('#personal')
      p.wait_for_function('typeof window.reply2==="function"')
     else:
      p.evaluate('window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}))')
     p.evaluate('async()=>{window.reply1();await new Promise(resolve=>setTimeout(resolve,100))}')
     assert p.is_disabled('#test') and p.is_disabled('#personal') and p.evaluate('!window.calls')
     if case=='overlap':
      status('#msg','Waiting for Slush')
      assert p.is_visible('#stop')
      p.evaluate('window.reply2()')
      status('#msg','Message signature verified locally')
      assert p.is_enabled('#test') and p.evaluate('window.personalCalls===2 && !window.calls')
     else:
      assert p.is_enabled('#connect') and not p.is_checked('#empty') and p.is_hidden('#stop')
    elif case in ['stall','stop']:
     status('#msg','Waiting for Slush')
     assert p.is_disabled('#personal')
     if case=='stall':p.clock.fast_forward(61000)
     else:p.click('#stop')
     status('#msg','No response' if case=='stall' else 'Stopped waiting')
     assert p.is_enabled('#personal') and p.is_disabled('#test')
     late_reply()
     assert p.is_disabled('#test') and p.evaluate('window.personalCalls===1 && !window.calls')
     p.click('#personal')
     status('#msg','Message signature verified locally')
     assert p.is_enabled('#test') and p.evaluate('window.personalCalls===2 && !window.calls')
    elif case in failures or case=='switchMessage':
     if case=='switchMessage':status('#state','Wallet changed')
     else:status('#msg',failures[case])
     assert p.is_disabled('#test') and p.evaluate('window.calls===0')
    else:
     status('#msg','Message signature verified locally')
     p.click('#test')
     if case=='txTimeout':
      p.wait_for_function('window.calls===1')
      p.clock.fast_forward(61000)
      late_reply()
      status('#tx','No response')
     elif case=='switch':
      status('#state','Wallet changed')
      assert p.is_disabled('#test')
     else:status('#tx',{'success':'Transaction signature verified locally','tamper':'different data','cancel':'declined'}[case])
     assert p.evaluate('window.calls===1 && window.personalCalls===1')
  assert not errors,errors
  assert seen==[url] and p.evaluate('!localStorage.length && !sessionStorage.length && !document.cookie')
  print('PASS',case,'only page loaded, no browser storage')
  p.close()
 b.close()
