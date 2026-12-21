"""One NFTree.net production build only. No HTTP endpoint or wallet."""
import base64
import ctypes
import errno
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

MARKER = "Verify NFTree primary release bytecode on NFTree.net"
DUAL_MARKER = "Verify paused NFTree sole administrator and permanent referrals"
DUAL_TREE = "53d16a232ab318a14cb299b6bff24c78fcd873b4"
SITE = "4d62f7a3-d5c0-4808-a01e-d00b6e232d88"
TREE = "a5de1a5fad21dae9d64b79d070191b556bf7c5af"
FRAMEWORK = "2177079a531428cdd05fc726d1fe539ea82ca34c"
RELEASE = ("https://github.com/MystenLabs/sui/releases/download/"
           "testnet-v1.86.1/sui-testnet-v1.86.1-ubuntu-x86_64.tgz")
ARCHIVE_SHA = "9a632333709e0b61703e0cf63def76082ebec2b14dbc33aedf734107d41139f0"
CLI_SHA = "2eff15ea8100faedc607e0c51783a0d5904fa6cd92a11a59feadd3388a12ae6c"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def verify(path, expected):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    require(digest.hexdigest() == expected, "Checksum mismatch: " + path.name)


def tools(tmp, env, framework=FRAMEWORK):
    archive = tmp / "sui.tgz"
    subprocess.run(["curl", "-q", "-fsSL", "--proto", "=https", "--retry", "1",
                    "--max-time", "240", "-o", archive, RELEASE],
                   env=env, check=True, timeout=300)
    verify(archive, ARCHIVE_SHA)
    cli = tmp / "sui"
    with tarfile.open(archive, "r|gz") as tar:
        for member in tar:
            if member.isfile() and Path(member.name).name == "sui":
                with cli.open("xb") as out:
                    shutil.copyfileobj(tar.extractfile(member), out)
                break
    verify(cli, CLI_SHA)
    cli.chmod(0o500)
    archive.unlink()

    # Populate the pinned Move cache before disabling networking.
    cache = tmp / ".move/git" / ("https___github_com_MystenLabs_sui_git_" + framework)
    cache.mkdir(parents=True)
    def dep(*args):
        subprocess.run(["git", *args], cwd=cache, env=env, check=True, timeout=120)
    dep("init", "-q")
    dep("remote", "add", "origin", "https://github.com/MystenLabs/sui.git")
    dep("config", "remote.origin.promisor", "true")
    dep("config", "remote.origin.partialclonefilter", "blob:none")
    dep("sparse-checkout", "set", "--cone", "crates/sui-framework/packages/move-stdlib",
        "crates/sui-framework/packages/sui-framework")
    dep("fetch", "-q", "--depth=1", "--filter=blob:none", "--no-tags", "origin", framework)
    dep("checkout", "-q", "--detach", framework)
    return cli


def offline():
    # Applied in the child before exec. Fail closed if the builder cannot
    # enforce the filter. Only local process communication is needed.
    lib = ctypes.CDLL("libseccomp.so.2")
    lib.seccomp_init.restype = ctypes.c_void_p
    ctx = ctypes.c_void_p(lib.seccomp_init(0x7fff0000))
    if not ctx.value:
        os._exit(125)
    for name in (b"socket", b"connect", b"io_uring_setup"):
        nr = lib.seccomp_syscall_resolve_name(name)
        if nr < 0 or lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, nr, 0):
            os._exit(125)
    if lib.seccomp_load(ctx):
        os._exit(125)


def main():
    marker = git("log", "-1", "--format=%s")
    if marker not in (MARKER, DUAL_MARKER):
        return
    dual = marker == DUAL_MARKER
    module = "dual" if dual else "primary"
    tree = DUAL_TREE if dual else TREE
    count = 56 if dual else 46
    root = "HEAD:contracts/" + module
    expected = {"NETLIFY": "true", "CONTEXT": "production", "BRANCH": "main",
                "SITE_ID": SITE, "COMMIT_REF": git("rev-parse", "HEAD")}
    require(all(os.environ.get(k) == v for k, v in expected.items())
            and os.environ.get("URL", "").rstrip("/") == "https://nftree.net",
            "Refusing to run outside the NFTree.net production build")
    require(git("rev-parse", "HEAD:contracts/primary") == TREE, "Unexpected package tree")
    require(git("rev-parse", root) == tree, "Unexpected rehearsal package")
    with tempfile.TemporaryDirectory(prefix="nftree-primary-") as scratch:
        tmp = Path(scratch)
        env = {"PATH": "/usr/bin:/bin", "HOME": scratch, "TMPDIR": scratch,
               "LANG": "C.UTF-8", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1",
               "NO_COLOR": "1", "RAYON_NUM_THREADS": "2"}
        package = tmp / "primary"
        # Only committed source files. No local caches or website secrets.
        sources = ["Move.toml", "Move.lock", f"sources/{module}.move"]
        tests = [f"tests/{module}_tests.move"] + ([] if dual else ["tests/vectors.move"])
        for name in sources + tests:
            dest = package / name
            dest.parent.mkdir(exist_ok=True, parents=True)
            dest.write_bytes(subprocess.check_output(["git", "show", root+"/"+name]))
        source = (package / tests[0]).read_text()
        cases = set(re.findall(r"(?m)^#\[test(?:,.*)?\]\s*fun (\w+)\(", source))
        require(len(cases) == count, "Unexpected test count")
        print("NFTree.net | Move package", tree, "| preparing pinned CLI and framework", flush=True)
        cli = tools(tmp, env)
        lock = (package / "Move.lock").read_bytes()
        env["GIT_ALLOW_PROTOCOL"] = "file"
        run = subprocess.run([cli, "move", "test", "--threads", "2"], cwd=package,
                             env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, text=True, timeout=180,
                             preexec_fn=offline, close_fds=True)
        log = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout)
        # Never print raw CLI output. First-run bootstrap can emit wallet material.
        for result, name in re.findall(rf"\[\s*(PASS|FAIL)\s*\]\s+primary::{module}_tests::(\w+)", log):
            if name in cases:
                print(f"[{result}] primary::{module}_tests::{name}", flush=True)
        for total, ok, failed in re.findall(r"Total tests: (\d+); passed: (\d+); failed: (\d+)", log):
            print(f"Total tests: {total}; passed: {ok}; failed: {failed}", flush=True)
        require(run.returncode == 0, "Move verification failed, exit "+str(run.returncode))
        require((package / "Move.lock").read_bytes() == lock, "Dependency lock changed")
        passed = re.findall(rf"\[\s*PASS\s*\]\s+primary::{module}_tests::(\w+)", log)
        require(len(passed) == count and set(passed) == cases and
                f"Test result: OK. Total tests: {count}; passed: {count}; failed: 0" in log,
                "Incomplete or unexpected test results")
        print(f"NFTree.net | all {count} pinned Move tests passed in the isolated VM")

        # Rebuild twice from the source-only input. Never distribute a test module.
        results = []
        for index in range(2):
            release = tmp / f"release-{index}"
            for name in sources:
                dest = release / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(subprocess.check_output(["git", "show", root+"/"+name]))
            subprocess.run([cli, "move", "build"], cwd=release, env=env,
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, check=True, timeout=180,
                           preexec_fn=offline, close_fds=True)
            require((release / "Move.lock").read_bytes() == lock, "Release dependency change")
            folder = release / "build/primary"
            require("test_mode: false" in (folder / "BuildInfo.yaml").read_text(), "Not release mode")
            modules = list((folder / "bytecode_modules").glob("*.mv"))
            require([m.name for m in modules] == [module+".mv"], "Unexpected modules")
            code = modules[0].read_bytes()
            tags = ((b"propose", b"approve", b"confirm_member", b"confirm_payout", b"buy", b"pause")
                    if dual else (b"approve_inventory", b"revoke_inventory", b"buy", b"confirm_keys"))
            require(code.startswith(bytes.fromhex("a11ceb0b")) and
                    not any(tag in code for tag in (b"unit_test_poison", b"fixture", b"primary_tests", b"dual_tests")) and
                    all(tag in code for tag in tags),
                    "Unexpected primary bytecode")
            results.append(code)
        require(results[0] == results[1], "Release bytecode mismatch")
        code = results[0]
        if dual:
            print("NFTREE_DUAL_REHEARSAL_SHA256", hashlib.sha256(code).hexdigest(), len(code), flush=True)
            return
        print("NFTREE_RELEASE_SHA256", hashlib.sha256(code).hexdigest(), len(code), flush=True)
        # Only the compiled public module goes to the build log, never site assets.
        for offset in range(0, len(code), 240):
            print("NFTREE_RELEASE_MV", offset, base64.b64encode(code[offset:offset+240]).decode(), flush=True)


if __name__ == "__main__":
    main()
