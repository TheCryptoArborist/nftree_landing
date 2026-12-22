"""Read-only NFTree.net overlay, no wallet or external navigation."""
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
import os
feed=None
def gate(r):
 q=r.request
 path=urlsplit(q.url).path
 if q.url.startswith('https://nftree.net/'):
  if q.method=='GET':
   if path=='/tradeport-test.js':return r.fulfill(path='netlify/functions/tradeport-inventory.mjs',content_type='text/javascript')
   if path=='/.netlify/functions/tradeport-inventory':
    return r.fulfill(json=feed) if feed else r.fulfill(status=503,body='')
   if path in ('/','/marketplace/'):return r.fulfill(path='public'+path+'index.html',content_type='text/html')
   if path in ('/app.js','/marketplace/market.js','/marketplace/port-feed.js','/marketplace/crown.js'):
    return r.fulfill(path='public'+path,content_type='text/javascript')
   return r.continue_()
  if path=='/.netlify/functions/nftree-partners' and q.method=='POST' and q.post_data_json.get('action')=='official':return r.continue_()
 if q.method=='POST' and q.url=='https://graphql.mainnet.sui.io/graphql':
  query=q.post_data_json['query']
  if query.startswith(('query TradePortTip','query TradePortRead','query PausedListing')) and 'mutation' not in query and 'executeTransaction' not in query:return r.continue_()
 r.abort()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path='/usr/bin/chromium',env={**os.environ,'HOME':os.getenv('NFTREE_BROWSER_HOME',os.environ['HOME'])},args=['--no-sandbox'])
 p=b.new_page(service_workers='block')
 p.route('**/*',gate)
 p.on('pageerror',lambda e: print('error',e))
 p.set_default_timeout(19000)
 def visit(path):p.goto('https://nftree.net'+path,wait_until='domcontentloaded')
 visit('/marketplace/')
 p.wait_for_selector('#retryFeed')
 feed,cache=p.evaluate("""async()=>{
 const fn=(await import('/tradeport-test.js')).default;
 const r=await fn(new Request(location.href));
 return [await r.json(),r.headers.get('Netlify-CDN-Cache-Control')] }""")
 assert 'max-age=300' in cache, feed
 rows=feed['listings']
 assert len(rows)==len(set(x['nftObjectId'] for x in rows))>16
 print(feed['checkpoint'],len(rows),cache)
 p.click('#retryFeed')
 for width in (1440,390,320):
  p.set_viewport_size({'width':width,'height':850})
  if width!=1440:visit('/marketplace/')
  for home in (False,True):
   if home:visit('/')
   grid,more,search=('#listingGrid','#marketMore','#listingSearch') if home else ('#grid','#more','#search')
   p.locator(grid if not home else '#marketResults').scroll_into_view_if_needed()
   p.wait_for_selector(grid+' > :nth-child(16)')
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,home)
   p.click(more)
   p.wait_for_selector(grid+' > :nth-child(17)')
   item=rows[-1]
   p.fill(search,str(item['nftreeNumber']))
   card=p.locator(grid+' > *').filter(has_text='#'+str(item['nftreeNumber'])).first
   card.wait_for()
   if home:
    link=card.locator('a').first
   else:
    card.click()
    link=p.locator('#actions a')
   href=link.get_attribute('href')
   assert href.startswith('https://www.tradeport.xyz/') and item['nftObjectId'] in href,href
   if not home:p.keyboard.press('Escape')
   p.click('button[data-source=official]')
   target='#pausedArt' if home else '#grid .card'
   p.wait_for_selector(target)
   label=p.inner_text(target)
   assert 'opening soon' in label.lower() and '2501' in label,label
   if not home:
    p.click(target)
    p.wait_for_selector('#detail[open]')
    assert 'opening soon' in p.inner_text('#channel').lower()
    assert p.locator('#actions button:disabled').count()
   print('PASS',width,home,label)
 b.close()
