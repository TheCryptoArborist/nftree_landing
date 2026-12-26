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
 for case in ['none','success','wrong','tamper','switch','cancel','multiple']:
  p=b.new_page(viewport={'width':390,'height':844});p.set_default_timeout(2500)
  if case!='none':
   mock=Path('scripts/wallet-check/mock.js').read_text().replace("async connect(){return {accounts}}","async connect(){window.connected=true;return {accounts}}")
   if case=='multiple':mock=mock.replace('return {accounts}', 'return {accounts:[...accounts,...accounts]}')
   if case=='cancel':mock=mock.replace('window.calls++;',"window.calls++;throw Error();")
   if case=='switch':mock=mock.replace('window.calls++;',"window.calls++;accounts.splice(0);")
   from tempfile import TemporaryDirectory
   with TemporaryDirectory(dir='scripts/wallet-check') as folder:
    src=Path(folder)/'mock.js'
    src.write_text(mock)
    js=subprocess.check_output(['node_modules/.bin/rolldown',str(src),'--format','iife'],text=True)
    p.add_init_script(script=js)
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
  if case=='none':assert p.is_disabled('#connect')
  else:
   p.click('#connect')
   assert p.is_disabled('#personal')
   if case=='multiple':assert p.is_disabled('#empty')
   else:
    p.check('#empty');assert p.is_disabled('#test')
    if case=='wrong':p.evaluate('window.wrong=true')
    p.click('#personal')
    if case=='wrong':
     p.get_by_text('Inconclusive. Nothing submitted.',exact=True).wait_for()
     assert p.is_disabled('#test') and p.evaluate('window.calls===0')
    else:
     p.get_by_text('Message signature verified locally').wait_for()
     if case=='tamper':p.evaluate('window.tamper=true')
     p.click('#test')
     p.get_by_text('Transaction signature verified locally' if case=='success' else 'Inconclusive. Nothing submitted.').wait_for()
     assert p.evaluate('window.calls===1 && window.personalCalls===1')
     if case=='switch':assert p.is_disabled('#test')
  assert seen==[url] and p.evaluate('!localStorage.length && !sessionStorage.length && !document.cookie')
  print('PASS',case,'only page loaded, no browser storage')
  p.close()
 b.close()
