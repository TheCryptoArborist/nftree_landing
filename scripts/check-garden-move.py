"""One NFTree.net build, offline Move tests and release inspection. No signer or publish command."""
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import tempfile

base = runpy.run_path(str(Path(__file__).with_name('nftree-move-build.py')))
git, require = base['git'], base['require']
marker = 'Verify isolated Garden Battles queues and settlement on NFTree.net'
if git('log', '-1', '--format=%s') != marker:
    raise SystemExit(0)

expected = {'NETLIFY': 'true', 'CONTEXT': 'production', 'BRANCH': 'main',
            'SITE_ID': base['SITE'], 'COMMIT_REF': git('rev-parse', 'HEAD')}
require(all(os.environ.get(k) == v for k,v in expected.items()) and
        os.environ.get('URL', '').rstrip('/') == 'https://nftree.net',
        'Wrong production builder')
# Move.toml, Move.lock and sources only from the isolated Garden Battles source tree.
tree = '4da00b6c5c0b61fde601f46b027f36f107c65aa9'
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
    require((package/'Move.lock').read_bytes()==lock, 'Move dependency change')
    passed = re.findall(r'\[\s*PASS\s*\]\s+(?:\w+::)?(\w+::\w+)',log)
    required = {
        *('matchmaking_tests::arena_'+name for name in (
            'registered_queue_matches','unregistered_queue_rejected','duplicate_target_rejected',
            'wrong_target_rejected','wrong_object_rejected','non_admin_rejected',
            'changed_payout_rejected','legacy_bank_stays_empty')),
        'fifth_move::original_layout_and_identity', 'fifth_move::only_top_three_tiers',
        'fifth_move::rejects_external_entitlement', 'fifth_move::rejects_external_balance_claim',
        'fifth_move::empty_legacy_snapshot_is_standard',
        'utils::probability_and_range_boundaries', 'utils::legacy_random_result_is_closed',
        'matchmaking_tests::legacy_queue_entry_is_closed',
        'matchmaking_tests::ranked_bot_rejects_legacy_snapshot_input',
    }
    # Collect both reports in the same build even if an assertion fails.
    release = tmp/'release'
    shutil.copytree(package, release, ignore=shutil.ignore_patterns('build','.move'))
    build = subprocess.run([cli,'move','build'],cwd=release,env=env,
        stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
        text=True,timeout=240,preexec_fn=base['offline'],close_fds=True)
    print(build.stdout,flush=True)
    require(build.returncode == 0, 'Release build failed')
    require((release/'Move.lock').read_bytes()==lock, 'Release dependencies changed')
    node = shutil.which('node')
    require(node is not None, 'Missing Node runtime')
    subprocess.run([node,'scripts/garden-abi/verify.mjs',release/'build'/'battle_garden'/'bytecode_modules'],
        env=env,stdin=subprocess.DEVNULL,check=True,timeout=60,preexec_fn=base['offline'],close_fds=True)
    require(result.returncode == 0, 'Move test failure')
    require(len(set(passed)) == len(passed) == 120 and required.issubset(passed)
            and 'Test result: OK. Total tests: 120; passed: 120; failed: 0' in log,
            'Incomplete Garden Battles test run')
    require('WC10007' not in log, 'Weak expected failure annotation')
    print('NFTree.net | Garden Battles 120/120 passed', flush=True)
