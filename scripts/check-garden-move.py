"""One NFTree.net build, offline Move tests only. No signer or publish command."""
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile

base = runpy.run_path(str(Path(__file__).with_name('nftree-move-build.py')))
git, require = base['git'], base['require']
marker = 'Run isolated Garden Battles rarity tests on NFTree.net'
if git('log', '-1', '--format=%s') != marker:
    raise SystemExit(0)

expected = {'NETLIFY': 'true', 'CONTEXT': 'production', 'BRANCH': 'main',
            'SITE_ID': base['SITE'], 'COMMIT_REF': git('rev-parse', 'HEAD')}
require(all(os.environ.get(k) == v for k,v in expected.items()) and
        os.environ.get('URL', '').rstrip('/') == 'https://nftree.net',
        'Wrong production builder')
# Move.toml, Move.lock and sources only from Garden Battles 9e04972.
tree = 'e75f84c83f120102664f7a79df66c1f0c52c51a2'
require(git('rev-parse', 'HEAD:scripts/garden-move') == tree, 'Game source mismatch')
with tempfile.TemporaryDirectory(prefix='garden-move-') as scratch:
    tmp = Path(scratch)
    package = tmp/'battle_garden'
    for name in git('ls-tree', '-r', '--name-only', tree).splitlines():
        dest = package/name
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(subprocess.check_output(['git','show',tree+':'+name]))
    lock = (package/'Move.lock').read_bytes()
    framework = 'b38bca86f0323b3fe8b6b7f4ca0cd7ae7faebe4b'
    require(framework.encode() in lock, 'Missing framework revision')
    env = {'PATH':'/usr/bin:/bin','HOME':scratch,'TMPDIR':scratch,
           'LANG':'C.UTF-8','GIT_TERMINAL_PROMPT':'0','GIT_CONFIG_NOSYSTEM':'1',
           'NO_COLOR':'1','RAYON_NUM_THREADS':'2'}
    print('NFTree.net | Garden Battles Move suite | '+tree, flush=True)
    cli = base['tools'](tmp, env, framework)
    env['GIT_ALLOW_PROTOCOL']='file'
    result = subprocess.run([cli,'move','test','--threads','2'],cwd=package,env=env,
        stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
        text=True,timeout=240,preexec_fn=base['offline'],close_fds=True)
    log = re.sub(r'\x1b\[[0-9;]*m','',result.stdout)
    print(log,flush=True)
    require(result.returncode == 0, 'Move test failure')
    require((package/'Move.lock').read_bytes()==lock, 'Move dependency change')
    passed = re.findall(r'\[\s*PASS\s*\]\s+(?:\w+::)?(\w+::\w+)',log)
    require(len(set(passed))==105 and 'fifth_move::original_layout_and_identity' in passed
            and 'fifth_move::only_top_three_tiers' in passed and
            'Test result: OK. Total tests: 105; passed: 105; failed: 0' in log,
            'Incomplete Garden Battles test run')
    print('NFTree.net | Garden Battles 105/105 passed, including both rarity tests')
