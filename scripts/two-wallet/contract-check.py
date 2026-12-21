"""Compare the Move source with the published NFTree.net allocation module. No VM execution."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

base='https://nftree.net'
def route(r):
    if r.request.method=='GET' and r.request.url in [base+'/',base+'/marketplace/allocation.js',base+'/marketplace/protocol.js']:
        return r.continue_()
    r.abort()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium')
    p=b.new_page(service_workers='block')
    p.route('**/*',route)
    p.goto(base+'/')
    print(json.dumps(p.evaluate(r"""async ([src,tests])=>{
      const {payouts,destinations}=await import('/marketplace/allocation.js');
      const assert=(ok,name)=>{if(!ok)throw Error(name)};
      const fields=['BUYBACK','FUND','PETER','DEV2'];
      fields.forEach((f,i)=>assert(src.includes('const '+f+': address = @'+destinations[i]+';'),f));
      const ref='0x'+'a'.repeat(64);
      const constants=[...src.matchAll(/(\d+) \* unit/g)].map(x=>BigInt(x[1]));
      assert(constants.length===5&&src.includes('let unit = price / 200;'),'units');
      const [t,f,r,d1,d2]=constants;
      const routes=['BUYBACK','FUND','to','PETER','DEV2'];
      routes.forEach((addr,i)=>assert(src.includes(', '+addr+', sale, '+i+', ctx);'),'route'));
      let samples=0;
      for(const price of [200n,25000000000n,42000000000n,18446744073709551600n]){
        for(const who of [null,ref]){
          const expected=[t,f,who?r:0n,who?d1:d2,who?d1:d2].map(v=>v*(price/200n));
          const legs=payouts(String(price),who);
          assert(legs.length===(who?5:4)&&legs.every(x=>expected[x.leg]===BigInt(x.amount))&&
            expected.reduce((a,b)=>a+b)===price&&expected[2]===(who?price/25n:0n),'split');
          samples++;
        }
      }
      const cases=[...tests.matchAll(/^#\[test(?:,.*)?\]\s*fun (\w+)\(/gm)].map(x=>x[1]);
      assert(cases.length===56&&new Set(cases).size===56,'suite');
      const admin='0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';
      assert(src.includes('const ADMIN: address = @'+admin+';')&&
        src.includes('fun owner(ctx: &TxContext) { assert!(ctx.sender() == ADMIN, ERole) }'),'admin');
      const gated=['init','pause','request_open','open','nominate','confirm_member','propose','approve','revoke','deposit','reprice','cancel'];
      const funcs=src.split(/\n(?:public )?fun /);
      for(const name of gated){
        const fn=funcs.find(f=>f.startsWith(name+'(')||f.startsWith(name+'<'));
        assert(fn&&/\)\s*(?:: u64 )?\s*\{\s*owner\(ctx\);/.test(fn),name);
      }
      assert(!src.includes('second(')&&!src.includes('developer: address'),'second role');
      return {admin,gated,origin:location.origin,scope:'Source comparisons only, no Move execution',addressesMatched:4,
        legMappingsMatched:5,splitComparisons:samples,testDeclarations:cases};
    }""",[Path('contracts/dual/sources/dual.move').read_text(),Path('contracts/dual/tests/dual_tests.move').read_text()]),indent=2))
    b.close()
