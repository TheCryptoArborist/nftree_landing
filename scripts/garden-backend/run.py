"""Single Git-connected NFTree.net production check. No service startup."""
import os, subprocess as sp, tempfile, shutil, re, hashlib, json
from pathlib import Path
root=Path(__file__).resolve().parent
def git(*cmd):return sp.check_output(['git',*cmd],text=True).strip()
if git('log','-1','--format=%s')!='Recheck corrected Garden Battles backend on NFTree.net':
    raise SystemExit(0)
expected=dict(SITE_ID='4d62f7a3-d5c0-4808-a01e-d00b6e232d88',NETLIFY='true',BRANCH='main',
              CONTEXT='production',COMMIT_REF=git('rev-parse','HEAD'))
if any(os.getenv(k)!=v for k,v in expected.items()) or os.getenv('URL','').rstrip('/')!='https://nftree.net':
    raise SystemExit('NFTree.net production builder required')
archive=root/'source.tar.gz'
if hashlib.sha256(archive.read_bytes()).hexdigest()!='0fd24823acfef251354ddecda57c8bd94901f7c008c5f9702efb19d3dba999dc':raise SystemExit('Backend source mismatch')
failures=[]
with tempfile.TemporaryDirectory(prefix='garden-backend-') as temp:
    work=Path(temp)
    sp.run(['tar','xzf',archive,'-C',temp],check=True)
    for name in ['isolated.mjs','validation.mjs']:shutil.copy(root/name,work)
    env=dict(PATH=os.environ['PATH'],HOME=temp,TMPDIR=temp,CI='true',TZ='UTC',LANG='C.UTF-8')
    def run(label,cmd,*,optional=False,seconds=180):
        print('GB START',label,flush=True)
        try:
            result=sp.run(cmd,cwd=temp,env=env,capture_output=True,text=True,timeout=seconds)
        except sp.TimeoutExpired:
            print('GB TIMEOUT',label,flush=True)
            if not optional:failures.append(label)
            return False
        lines=(result.stdout+'\n'+result.stderr).splitlines()
        for line in lines:
            if re.search(r'^# (tests|pass|fail|cancelled|skipped|todo|duration_ms) |Fixture assertions|^not ok ',line):
                print('GB',label,line[:200])
        if result.returncode:
            if not optional:failures.append(label)
            details=[s for s in lines if 'error TS' in s or 'Error' in s or 'error:' in s or 'expected:' in s or 'actual:' in s]
            for msg in (details or lines[-18:])[:35]:print('GB DIAGNOSTIC',msg[:350])
        print('GB END',label,result.returncode,flush=True)
        return result.returncode==0
    print('GB source a9c68e63d8d238b62eef52dd18c2e533738d8dc8',flush=True)
    npm=['npm','ci','--include=dev','--no-audit','--no-fund','--fetch-retries=2']
    if not run('install',npm,optional=True):
        if not run('install-retry',npm+['--legacy-peer-deps']):raise SystemExit('Backend install failed')
    env.update(NODE_ENV='test',DATA_DIR=temp,GARDEN_BATTLES_DB_PATH=str(work/'suite.db'))
    config={'extends':'./tsconfig.json','compilerOptions':{'incremental':False},
            'include':['server/**/*.ts','server/**/*.mts','shared/**/*.ts'],'exclude':['node_modules','**/*.test.ts']}
    (work/'tsconfig.backend.json').write_text(json.dumps(config))
    run('backend-types',['node_modules/.bin/tsc','-p','tsconfig.backend.json','--pretty','false'])
    run('server-bundle',['node_modules/.bin/esbuild','server/index.ts','--platform=node','--packages=external','--bundle','--format=esm','--outdir=dist'])
    files=sorted(str(p.relative_to(work)) for d in ['server','shared'] for ext in ['ts','mjs'] for p in (work/d).glob('*.test.'+ext))
    print('GB suite',len(files),'files',flush=True)
    if len(files)!=29:failures.append('unexpected file count')
    node=['node','--import','./isolated.mjs','--import','tsx']
    run('server-shared',node+['--test','--test-reporter=tap','--test-concurrency=1']+files)
    run('legacy',node+['validation.mjs','legacy'])
    # Inject synthetic identifiers only into this temporary copy after compiling the unmodified source.
    source=work/'server/arena-release.mjs'
    code=source.read_text()
    if code.count('const release = null;')!=1:raise SystemExit('Release not disabled')
    source.write_text(code.replace('const release = null;',"""const release={packageId:'0x'+'d'.repeat(64),origin:'0x'+'d'.repeat(64),queues:{50:'0x'+'e'.repeat(64),75:'0x'+'f'.repeat(64)},admissions:true};"""))
    env.update(GARDEN_BATTLES_DB_PATH=str(work/'arena.db'),BATTLE_CALL_PACKAGE_ID='0x'+'d'*64,GARDEN_RARITY_PACKAGE_ID='0x'+'d'*64)
    for mode in ['arena','restart']:run(mode,node+['validation.mjs',mode])
print('GB FINAL',failures or 'PASS',flush=True)
if failures:raise SystemExit('Garden backend checks failed')
