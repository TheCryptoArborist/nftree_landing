"""NFTree.net only. Only dedicated read-only subprocesses receive production DB access."""
import base64
import ctypes as c
import errno
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

marker = 'Rehearse NFTree pool ledger migration without activation'
site = '4d62f7a3-d5c0-4808-a01e-d00b6e232d88'
url = 'https://registry.npmjs.org/@embedded-postgres/linux-x64/-/linux-x64-17.12.0-beta.19.tgz'
integrity = '8N6O9R9fadbb8Fnab2DUwhjVr4zKck8+Z1kTuEKiMdPvlzySv1vVNZLCttsv3ErkIkDwvHq0eWBNi9kAmfrPcw=='
root = Path(__file__).resolve().parents[2]
here = Path(__file__).resolve().parent


def guard():
    # Block all socket families except AF_UNIX before starting PostgreSQL or Node.
    class Comparison(c.Structure):
        _fields_ = [('arg',c.c_uint),('op',c.c_int),('a',c.c_uint64),('b',c.c_uint64)]
    lib = c.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype = c.c_void_p
    ctx = c.c_void_p(lib.seccomp_init(0x7fff0000))
    cmp = Comparison(0,1,1,0)  # SCMP_CMP_NE, AF_UNIX
    for name in (b'socket',b'io_uring_setup'):
        nr = lib.seccomp_syscall_resolve_name(name)
        if not ctx or nr<0 or lib.seccomp_rule_add_array(ctx,0x50000|errno.EPERM,nr,
                int(name==b'socket'),c.byref(cmp)):
            os._exit(125)
    if lib.seccomp_load(ctx):
        os._exit(125)


recovery_marker = 'Verify NFTree recovery via private pipe without activation'


def logical_recovery(work, safe):
    node=shutil.which('node')
    for name in ['recovery-data.mjs','recovery-restore.mjs']:
        shutil.copyfile(here/name,work/name)
    reader={k:os.environ[k] for k in ['NETLIFY','CONTEXT','BRANCH','SITE_ID','URL',
            'COMMIT_REF','NETLIFY_DB_URL','PATH'] if k in os.environ}
    if not reader.get('NETLIFY_DB_URL'):
        raise RuntimeError('No production reader available')
    reader['NFTREE_VERIFIED_COMMIT']=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()
    # Dedicated anonymous pipe. Never route the export through stdout or a log file.
    source,sink=os.pipe()
    with os.fdopen(source,'rb') as incoming, os.fdopen(sink,'wb') as outgoing:
        with subprocess.Popen([node,here/'recovery-read.mjs',str(sink)],cwd=root,env=reader,
                             pass_fds=(sink,),stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as child:
            outgoing.close()
            try:
                check=subprocess.run([node,work/'recovery-restore.mjs'],cwd=work,env=safe,
                                     stdin=incoming,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                                     preexec_fn=guard,timeout=100)
                incoming.close()
                rc=child.wait(timeout=5)
                if rc:
                    raise RuntimeError(f'Read-only export stopped at stage {rc}')
                if check.returncode or check.stdout.strip()!=b'RECOVERY_OK':
                    raise RuntimeError(f'Isolated restore stopped at stage {check.returncode}')
            finally:
                if child.poll() is None:
                    child.kill()


dual_marker = 'Verify paused NFTree sole administrator and permanent referrals'
transport_marker = 'Rehearse NFTree private order signers with payments disabled'


def run(work,recovery=False,transport=False):
    safe = dict(HOME=str(work),TMPDIR=str(work),PATH='/usr/bin:/bin',LANG='C',LC_ALL='C')
    def command(*args, isolated=True, timeout=60):
        subprocess.run(args, cwd=work, env=safe, check=True, timeout=timeout,
                       stdin=subprocess.DEVNULL, preexec_fn=guard if isolated else None)

    # Rehearse the exact release SQL in the disposable database.
    release=root/'netlify/database/migrations/20261220010000_pool_settlement_ledger.sql'
    # Copy only committed source and selected migrations to scratch space.
    shutil.copyfile(root/'netlify/database/migrations/20261220231500_creator_names.sql',work/'referral-names.sql')
    for name in ['public/marketplace/referral-name.js','marketplace/pool-validator-reader.mjs','marketplace/pool-record.mjs',
                 'marketplace/pool-certificate.mjs','marketplace/pool-evidence.mjs','marketplace/pool-admission.mjs','public/marketplace/pool-pilot.js','marketplace/pool-recovery.mjs','marketplace/pool-recovery-job.mjs','marketplace/pool-capture.mjs','public/marketplace/pool-capture.js','marketplace/pool-dashboard.mjs','src/pool-referral.js','marketplace/pool-consent.mjs','marketplace/pool-service.mjs','marketplace/pool-sale.mjs','marketplace/pool-ledger.sql',
                 'marketplace/pool-preflight.sql','marketplace/pool-postflight.sql','marketplace/pool-rollback.sql','src/primary-order.js','marketplace/checkout.mjs','marketplace/enrollment.mjs','marketplace/dual-binding.mjs','public/marketplace/protocol.js',
                 'marketplace/order-service.mjs','marketplace/settlement.mjs','public/marketplace/payout-proof.js',
                 'public/marketplace/allocation.js','netlify/functions/grove-core.mjs',
                 'netlify/functions/nftree-partners.mjs'] + [
                     'netlify/database/migrations/'+n+'.sql' for n in
                     ['20261216220000_nftree_referrals','20261217010000_referral_networks',
                      '20261217020000_primary_reviews','20261217040000_permanent_referrals','20261217050000_order_guards','20261217060000_market_readiness']]:
        (work/name).parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(root/name,work/name)
    if release.exists():
        shutil.copyfile(release,work/'marketplace/pool-ledger.sql')
    for name in ['public/app.js','public/marketplace/pool-read.js','public/marketplace/pool-mint.js',
                 'public/marketplace/settlements/ledger.js','public/marketplace/referral-panel.js','public/marketplace/market.js','public/marketplace/checkout.js',
                 'public/marketplace/payouts/payouts.js']:
        (work/name).parent.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(root/name,work/name)
        command(shutil.which('node'),'--check',work/name)
    (work/'package.json').write_text('{"type":"module"}')
    (work/'node_modules').symlink_to(root/'node_modules',target_is_directory=True)
    shutil.copyfile(here/'suite.mjs',work/'suite.mjs')
    shutil.copyfile(here/'pool-migration.mjs',work/'pool-migration.mjs')
    shutil.copyfile(here/'recovery-db.mjs',work/'recovery-db.mjs')
    shutil.copyfile(here/'capture-flow.mjs',work/'capture-flow.mjs')
    shutil.copyfile(here/'pool-fixtures.mjs',work/'pool-fixtures.mjs')
    # Replace dependencies in the throwaway copy only. No live RPC or database.
    def replace(path,old,new):
        p=work/path
        text=p.read_text()
        if text.count(old)!=1:
            raise RuntimeError('Unexpected dependency in '+path)
        p.write_text(text.replace(old,new))
    replace('marketplace/checkout.mjs','const approved = null;',
            'const approved = globalThis.fixture.config;')
    replace("marketplace/pool-service.mjs","const firstCheckpoint=null;","const firstCheckpoint=100;")
    replace('public/marketplace/pool-pilot.js','function pilotPlan(){return null;}',
            'function pilotPlan(){return globalThis.fixture.pilot;}')
    replace('public/marketplace/pool-capture.js','const trackPoolSales=false;', 'const trackPoolSales=true;')
    replace('marketplace/pool-capture.mjs','const sources=null;', 'const sources=null;')
    replace('marketplace/pool-capture.mjs','export function poolReaders(){',
            'export function poolReaders(){if(globalThis.fixture.poolReaders)return globalThis.fixture.poolReaders;')
    proof='public/marketplace/payout-proof.js'
    replace(proof,"import { destinations } from './allocation.js';",'const destinations = globalThis.fixture.proofWallets;')
    replace(proof,"export const projectAdmin = '0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';",
            'export const projectAdmin = globalThis.fixture.admin;')
    fn='netlify/functions/nftree-partners.mjs'
    replace(fn,"import { getDatabase } from '@netlify/database';",
            'const getDatabase = () => globalThis.fixture.db;')
    replace(fn,"import { SuiGrpcClient } from '@mysten/sui/grpc';",'')
    replace(fn,"const client = new SuiGrpcClient({network:'mainnet',baseUrl:process.env.SUI_GRPC_URL || 'https://fullnode.mainnet.sui.io:443'});",
            'const client = globalThis.fixture.client;')
    replace(fn,'const orderSigners = null;', 'const orderSigners = globalThis.fixture.signers;')
    if transport:
        if recovery:
            raise RuntimeError('Synthetic checkout only')
        safe['NFTREE_PRIVATE_SIGNERS']='1'
        shutil.copyfile(here/'private-signers.mjs',work/'private-signers.mjs')
        # Keep the same TLS stack, URL hostname verification and certificate pins.
        # Route the test copy over AF_UNIX so seccomp still denies all IP sockets.
        replace('marketplace/order-service.mjs','request(endpoint,{...config,agent:false,',
                "request(endpoint,{...config,agent:false,servername:endpoint.hostname,"
                "socketPath:process.cwd()+'/'+endpoint.hostname+'.sock',")
    archive=work/'pg.tgz'
    command('curl','-q','-fsSL','--proto','=https','--retry','1','-o',archive,url,isolated=False)
    if hashlib.sha512(archive.read_bytes()).digest()!=base64.b64decode(integrity):
        raise RuntimeError('PostgreSQL integrity failure')
    with tarfile.open(archive) as tar:
        for item in tar:
            if not item.isfile() or not item.name.startswith('package/native/'):
                continue
            dest=(work/item.name).resolve()
            if not dest.is_relative_to(work/'package/native'):
                raise RuntimeError('Invalid path')
            dest.parent.mkdir(parents=True,exist_ok=True)
            with dest.open('xb') as f:
                shutil.copyfileobj(tar.extractfile(item),f)
            dest.chmod(0o700 if dest.parent.name=='bin' else 0o600)
    native=work/'package/native'
    for link in json.loads((native/'pg-symlinks.json').read_text()):
        src,dst=[(work/'package'/link[k]).resolve() for k in ['source','target']]
        if src.parent!=native/'lib' or dst.parent!=native/'lib':
            raise RuntimeError('Invalid library link')
        dst.symlink_to(src)
    safe['LD_LIBRARY_PATH']=str(native/'lib')
    pg=native/'bin'
    data=work/'data'
    command(pg/'initdb','--no-sync','-A','trust','-U','fixture','-E','UTF8','-D',data)
    with (data/'postgresql.conf').open('a') as f:
        f.write("\nlisten_addresses = ''\nunix_socket_directories = '"+str(work)+"'\nunix_socket_permissions = 0700\n")
    command(pg/'pg_ctl','-D',data,'-l',work/'pg.log','-w','start')
    try:
        del safe['LD_LIBRARY_PATH']
        safe['NFTREE_CHECKOUT_FIXTURE']=str(work)
        if recovery:
            logical_recovery(work,safe)
            return
        # Require explicit completion evidence from the isolated process.
        with (work/'checks.log').open('w+') as log:
            subprocess.run([shutil.which('node'),work/'suite.mjs'],cwd=work,env=safe,
                           stdin=subprocess.DEVNULL,stdout=log,preexec_fn=guard,timeout=90,check=True)
            log.seek(0)
            output=log.read()
        if transport:
            for line in ('AUTH PASS private TLS, two restricted readers, certificate pins and offline signers',
                         'AUTH PASS either outage leaves an unsigned reservation and no credit',
                         'AUTH PASS four paired authorizations and signed-order replay blocked'):
                if output.splitlines().count(line)!=1:
                    raise RuntimeError('Missing private signer evidence')
        print(output,flush=True)
        for evidence in ('DUAL PASS permanent root and linked imports, replay, conflict and unknown buyer',
                         'POOL PASS wrong pair rolled back before submission',
                         'POOL PASS exhausted recovery remains visible for manual review',
                         'POOL PASS validator adapter recovery and rollback with synthetic evidence',
                         'POOL PASS single pilot consent and paused receipt recovery',
                         'POOL PASS manual review excludes active consent, redacts proofs and removes recovered cases',
                         'POOL PASS signed review recovered after outage without wallet, resubmission or payment',
                         'POOL PASS reviewed checkout, rollback, lost response and idempotent receipt',
                         'POOL PASS busy ledger, atomic failure, historical backfill, duplicate install, empty rollback and reinstall',
                         'POOL PASS historical original and concurrent cross-channel claim blocked',
                         'POOL PASS occupied rollback refused, immutable consent and receipts, claim parity',
                         'Pool sale tests passed for permanent, linked and direct wallets',
                         'NAMES PASS transactional install, rollback and reinstall',
                         'NAMES PASS unique claims, signed ownership, past sale unchanged and future 4 percent',
                         'NFTree.net checkout suite complete 44'):
            if evidence not in output.splitlines():
                raise RuntimeError('Missing rehearsal result: '+evidence)
    finally:
        safe['LD_LIBRARY_PATH']=str(native/'lib')
        command(pg/'pg_ctl','-D',data,'-m','immediate','-w','stop')


if __name__=='__main__':
    def git(*args):
        return subprocess.check_output(['git',*args],text=True).strip()
    if git('log','-1','--format=%s')=='Check NFTree pilot availability read only':
        result=subprocess.run(['node',here/'pilot-exists.mjs'],cwd=root,stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,timeout=45)
        value=result.stdout.strip()
        if result.returncode or value not in ('NFTree pilot availability MATCH','NFTree pilot availability NONE',
                                              'NFTree pilot availability INCONCLUSIVE'):
            raise SystemExit('Pilot availability unavailable')
        print(value,flush=True)
    elif git('log','-1','--format=%s')=='Install NFTree settlement ledger with payments disabled':
        with tempfile.TemporaryDirectory(prefix='nftree-orders-',dir='/tmp') as tmp:
            run(Path(tmp))
        result=subprocess.run(['node',here/'production-read.mjs'],cwd=root,check=True,
                              stdout=subprocess.PIPE,text=True,timeout=35)
        if 'NFTree read-only production checks passed and transaction rolled back' not in result.stdout.splitlines():
            raise RuntimeError('No confirmed read-only preflight result')
        print('NFTree read-only production checks passed and transaction rolled back',flush=True)
    elif git('log','-1','--format=%s') in (marker,recovery_marker,transport_marker,dual_marker,
            'Simplify NFTree homepage and referral panels',
            'Load official NFTree inventory independently of TradePort',
            'Release NFTree creator names with payments disabled','Rehearse creator names and future referrals in isolation','Rehearse pool receipt capture with live tracking disabled',
            'Rehearse signed pool recovery with tracking and payments disabled',
            'Publish read-only referral review and rehearse recovery with payments disabled',
            'Rehearse one-buyer tracking pilot with live capture disabled',
            'Rehearse validator recovery with tracking and payments disabled',
            'Rehearse paired pool admission and recovery with tracking disabled'):
        transport=git('log','-1','--format=%s')==transport_marker
        recovery=git('log','-1','--format=%s')==recovery_marker
        expected={'NETLIFY':'true','CONTEXT':'production','BRANCH':'main','SITE_ID':site,
                  'COMMIT_REF':git('rev-parse','HEAD')}
        if os.getenv('URL','').rstrip('/')!='https://nftree.net' or any(
                os.getenv(k)!=v for k,v in expected.items()):
            raise SystemExit('NFTree.net production builder required')
        if recovery and (git('rev-parse','HEAD:netlify/database/migrations')!='257bb046e053dbfcc60556f4e10cff8b8f79595b' or
                         git('rev-parse','HEAD:marketplace')!='5986ed4a2191faa1d029fba580c22661f9421d00'):
            raise SystemExit('Recovery input mismatch')
        with tempfile.TemporaryDirectory(prefix='nftree-orders-',dir='/tmp') as tmp:
            run(Path(tmp),recovery,transport)
        if transport:
            if os.path.lexists(tmp):
                raise RuntimeError('Temporary signer cleanup incomplete')
            print('NFTree disposable signer and PostgreSQL cleanup passed')
        if recovery:
            if os.path.lexists(tmp):
                raise RuntimeError('Temporary database cleanup incomplete')
            print('NFTree logical recovery, row comparisons, install, rollback and cleanup passed')
    elif git('log','-1','--format=%s')=='Check Release 2 compatibility on NFTree.net read only':
        # Reviewed public, function and migration trees. This branch cannot install anything or publish a route.
        expected={'NETLIFY':'true','CONTEXT':'production','BRANCH':'main','SITE_ID':site,
                  'COMMIT_REF':git('rev-parse','HEAD')}
        if os.getenv('URL','').rstrip('/')!='https://nftree.net' or any(
                os.getenv(k)!=v for k,v in expected.items()):
            raise SystemExit('NFTree production builder required')
        pins={'public':'b5ca03a43174010434c30cbd096630d5071a07ca',
              'netlify/functions':'8d36a3ed216810da169c3f6fa28618c66a7ed0c7',
              'netlify/database/migrations':'d641a0ab4519c65a4e6c75785d7fa738112e6d29'}
        if any(git('rev-parse','HEAD:'+path)!=tree for path,tree in pins.items()):
            raise SystemExit('Production baseline changed')
        sql=root/'marketplace'/'release2-preflight.sql'
        if hashlib.sha256(sql.read_bytes()).hexdigest()!='51710f43b1ea490608633e2af24e80bb41624e502d0f91f04f7bfcd63bfe14d2':
            raise SystemExit('Check file changed')
        result=subprocess.run(['node','--input-type=module','-e',"""
            import {productionRead} from './scripts/checkout-checks/release2-read.mjs';
            try{
              const holds=await productionRead();
              console.log(JSON.stringify(holds));
            }catch{process.exitCode=1}
        """],cwd=root,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
           text=True,timeout=35)
        if result.returncode:
            raise SystemExit('R2 production read incomplete')
        holds=json.loads(result.stdout)
        if type(holds)!=list or any(type(k)!=str or not k.replace('_','').isalpha() or len(k)>48 for k in holds):
            raise SystemExit('Unexpected preflight output')
        if holds:
            raise SystemExit('R2 held on '+', '.join(holds))
        print('R2 production read-only PASS, transaction rolled back',flush=True)
