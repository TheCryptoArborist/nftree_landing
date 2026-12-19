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
marker = 'Verify Garden Battles admission switch on NFTree.net'
if git('log', '-1', '--format=%s') != marker:
    raise SystemExit(0)

expected = {'NETLIFY': 'true', 'CONTEXT': 'production', 'BRANCH': 'main',
            'SITE_ID': base['SITE'], 'COMMIT_REF': git('rev-parse', 'HEAD')}
require(all(os.environ.get(k) == v for k,v in expected.items()) and
        os.environ.get('URL', '').rstrip('/') == 'https://nftree.net',
        'Wrong production builder')
# Move.toml, Move.lock and sources only from the isolated Garden Battles source tree.
tree = 'd9ad4410a37f7b6adce2cdddaeedf6cf52dff553'
require(git('rev-parse', 'HEAD:scripts/garden-move') == tree, 'Game source mismatch')
with tempfile.TemporaryDirectory(prefix='garden-move-') as scratch:
    tmp = Path(scratch)
    package = tmp/'battle_garden'
    for name in git('ls-tree', '-r', '--name-only', tree).splitlines():
        dest = package/name
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(subprocess.check_output(['git','show',tree+':'+name]))
    lock = (package/'Move.lock').read_bytes()
    # The root manifest now points to V16. Only its own manifest digest may refresh.
    def pinned(data):
        return re.sub(rb'(\[pinned\.(?:mainnet|testnet)\.battle_garden\][^\[]*?manifest_digest = ")[A-F0-9]{64}"',rb'\1ROOT"',data)
    require(b'published-at = "0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec"' in
            (package/'Move.toml').read_bytes(), 'Wrong Garden Battles target')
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
    require(pinned((package/'Move.lock').read_bytes())==pinned(lock), 'Move dependency change')
    passed = re.findall(r'\[\s*PASS\s*\]\s+(?:\w+::)?(\w+::\w+)',log)
    required = {
        'matchmaking_tests::gate_default_pvp_closed',
        'matchmaking_tests::gate_default_bot_closed',
        'matchmaking_tests::gate_proof_pvp_closed',
        'matchmaking_tests::gate_proof_bot_closed',
        'matchmaking_tests::gate_blocks_second_deposit',
        'matchmaking_tests::gate_missing_queues',
        'matchmaking_tests::gate_missing_standard',
        'matchmaking_tests::gate_non_admin_open',
        'matchmaking_tests::gate_non_admin_close',
        'matchmaking_tests::gate_former_admin_rejected',
        'matchmaking_tests::gate_global_pause_wins',
        'matchmaking_tests::gate_reopen_preserves_terms',
        'matchmaking_tests::gate_refund_after_close',
        'matchmaking_tests::gate_surrender_after_close',

        *('matchmaking_tests::timing_'+mode+'_'+case for mode in ('bot','pvp') for case in
          ('one_ms_early','at_deadline','after_deadline','move_resets','reset_expires','outsider')),
        'matchmaking_tests::timing_pvp_epoch_early','matchmaking_tests::timing_pvp_own_turn',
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
    require(pinned((release/'Move.lock').read_bytes())==pinned(lock), 'Release dependencies changed')
    node = shutil.which('node')
    require(node is not None, 'Missing Node runtime')
    subprocess.run([node,'scripts/garden-abi/verify.mjs',release/'build'/'battle_garden'/'bytecode_modules'],
        env=env,stdin=subprocess.DEVNULL,check=True,timeout=60,preexec_fn=base['offline'],close_fds=True)
    require(result.returncode == 0, 'Move test failure')
    require(len(set(passed)) == len(passed) == 148 and required.issubset(passed)
            and 'Test result: OK. Total tests: 148; passed: 148; failed: 0' in log,
            'Incomplete Garden Battles test run')
    require('WC10007' not in log, 'Weak expected failure annotation')
    print('NFTree.net | Garden Battles 148/148 passed', flush=True)

    # Export only the eight reviewed Move binaries. No environment, source
    # paths, wallet data or other build artifacts enter this allowlist.
    import base64, hashlib, zlib
    expected_hashes = {
        "battle.mv": "868e3655d8617943d7712002de27e8e65e34302e6d3f45775d4dc46a930a1011",
        "config.mv": "196cfde32db08ec897b1d83c29fcb1f2e2b568516e8f6586178fdcfbdb3b0447",
        "errors.mv": "f3b7a8b99cfb8360226b87afd41369eeb493bf9329d3e3ecf19678dfac3bda86",
        "fifth_move.mv": "ad69ec342daa296226d49ac7f4519b0ba17c0b9d8414cbc9418ae16ae7c6ec34",
        "matchmaking.mv": "b74c7c79e1028346b530664b379de6cbfa70b0d5963e3c4fc2900bfe0dd481bc",
        "nft.mv": "9bce6aa99ac216e3624fff5ce02d50fa493f35f29e2b0cbab5d5c0913152a2f4",
        "tree_lock.mv": "fe50ac0fb89021f73cbe84933948486be98b78913beadc277cc800a7de2538a8",
        "utils.mv": "0ebcd4d8025714b609576108040d75083602d5e44da74925783e957d33e76af9"
    }
    folder = release/'build'/'battle_garden'/'bytecode_modules'
    require(len(expected_hashes)==8 and
            {f.name for f in folder.glob('*.mv')}==set(expected_hashes), 'Module set changed')
    modules = {name:(folder/name).read_bytes() for name in expected_hashes}
    changed = {name for name,data in modules.items()
               if hashlib.sha256(data).hexdigest()!=expected_hashes[name]}
    require(changed == {'battle.mv','config.mv','matchmaking.mv'}, 'Unexpected module changes')
    print('Arena switch verified. Five unchanged modules and three revised modules.',flush=True)
    for name,data in modules.items():
        encoded = base64.b64encode(zlib.compress(data,9)).decode('ascii')
        for i in range(0,len(encoded),400):
            print('GardenModule',name,i,encoded[i:i+400],flush=True)
