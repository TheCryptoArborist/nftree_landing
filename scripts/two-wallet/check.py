"""Run from the NFTree project root. Only the two live receipt queries may leave the browser."""
from pathlib import Path
import asyncio,json,subprocess,sys
from playwright.async_api import async_playwright

origin='https://admin.nftree.net/'
bundle=Path(subprocess.check_output(['node','scripts/two-wallet/build.mjs',*sys.argv[1:]],text=True).strip())/'fixture.js'

async def run():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path='/usr/bin/chromium')
        queries=[]
        async def new_page(live=False):
            ctx=await browser.new_context(service_workers='block')
            async def route(r):
                req=r.request
                if req.method=='GET' and req.url==origin:
                    return await r.continue_()
                if req.method=='GET' and req.url.startswith(origin+'access.js?'):
                    return await r.fulfill(path=bundle,content_type='application/javascript')
                if live and req.method=='POST' and req.url=='https://graphql.mainnet.sui.io/graphql':
                    q=req.post_data_json['query']
                    if q.startswith(('query PublicationReceipt(', 'query CurrentControls(')) and not any(t in q for t in ['mutation','executeTransaction','simulateTransaction']):
                        queries.append(q.split('(')[0])
                        return await r.continue_()
                return await r.abort()
            await ctx.route('**/*',route)
            page=await ctx.new_page()
            await page.goto(origin)
            return page
        reader=await new_page(True)
        before=await reader.evaluate('Dual.live()')
        model,owner,developer,buyers=await asyncio.gather(*(new_page() for _ in range(4)))
        accounts=[]
        pages={}
        for p in [owner,developer]+[buyers]*9:
            wallet=await p.evaluate('Dual.init()')
            accounts.append(wallet)
            pages[wallet['address']]=p
        async def sign(address,body):
            if body['action']=='buy' and pages[address]!=buyers:
                raise ValueError('Unexpected admin purchase signature')
            return await pages[address].evaluate('args=>Dual.sign(...args)',[address,body])
        await model.expose_function('fixtureSign',sign)
        async def approve(address,step):
            target=owner if step['action']=='nominate' else developer
            assert pages[address]==target
            return await target.evaluate('args=>Dual.approvalSign(...args)',[address,step])
        async def personal(address,message):
            assert pages[address]==buyers
            return await buyers.evaluate('args=>Dual.personal(...args)',[address,message])
        await model.expose_function('approvalSign',approve)
        await model.expose_function('personal',personal)
        try:
            result=await model.evaluate('ids=>Dual.run(ids)',accounts)
        finally:
            after=await reader.evaluate('Dual.live()')
            await browser.close()
        print(json.dumps(dict(origin=origin,scope='Local test bundle substituted in isolated admin.nftree.net browser contexts. Disposable SDK identities, simulated sales, synthetic referral records. No live Slush, Move VM, permanent registration or execution.',before=before,after=after,reads=queries,model=result),indent=2))
asyncio.run(run())
