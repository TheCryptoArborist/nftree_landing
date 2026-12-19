"""One NFTree.net production build only. No HTTP endpoint or wallet."""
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

MARKER = "Keep NFTree payout verification visible across wallet switches"
SITE = "4d62f7a3-d5c0-4808-a01e-d00b6e232d88"
TREE = "67d7a6433a6d11e166c85ea4aeb76f65d86d2182"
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
    if git("log", "-1", "--format=%s") != MARKER:
        return
    expected = {"NETLIFY": "true", "CONTEXT": "production", "BRANCH": "main",
                "SITE_ID": SITE, "COMMIT_REF": git("rev-parse", "HEAD")}
    require(all(os.environ.get(k) == v for k, v in expected.items())
            and os.environ.get("URL", "").rstrip("/") == "https://nftree.net",
            "Refusing to run outside the NFTree.net production build")
    require(git("rev-parse", "HEAD:contracts/primary") == TREE, "Unexpected package tree")
    with tempfile.TemporaryDirectory(prefix="nftree-primary-") as scratch:
        tmp = Path(scratch)
        env = {"PATH": "/usr/bin:/bin", "HOME": scratch, "TMPDIR": scratch,
               "LANG": "C.UTF-8", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1",
               "NO_COLOR": "1", "RAYON_NUM_THREADS": "2"}
        package = tmp / "primary"
        # Only committed source files. No local caches or website secrets.
        for name in ("Move.toml", "Move.lock", "sources/primary.move",
                     "tests/primary_tests.move", "tests/vectors.move"):
            dest = package / name
            dest.parent.mkdir(exist_ok=True, parents=True)
            dest.write_bytes(subprocess.check_output(["git", "show", "HEAD:contracts/primary/"+name]))
        source = (package / "tests/primary_tests.move").read_text()
        cases = set(re.findall(r"(?m)^#\[test(?:,.*)?\]\s*fun (\w+)\(", source))
        require(len(cases) == 44, "Expected 44 distinct test declarations")
        print("NFTree.net | Move package", TREE, "| preparing pinned CLI and framework", flush=True)
        cli = tools(tmp, env)
        lock = (package / "Move.lock").read_bytes()
        env["GIT_ALLOW_PROTOCOL"] = "file"
        run = subprocess.run([cli, "move", "test", "--threads", "2"], cwd=package,
                             env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, text=True, timeout=180,
                             preexec_fn=offline, close_fds=True)
        log = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout)
        print(log, flush=True)
        require(run.returncode == 0, "Move verification failed, exit "+str(run.returncode))
        require((package / "Move.lock").read_bytes() == lock, "Dependency lock changed")
        passed = re.findall(r"\[\s*PASS\s*\]\s+primary::primary_tests::(\w+)", log)
        require(len(passed) == 44 and set(passed) == cases and
                "Test result: OK. Total tests: 44; passed: 44; failed: 0" in log,
                "Incomplete or unexpected test results")
        print("NFTree.net | all 44 pinned Move tests passed in the isolated VM")


if __name__ == "__main__":
    main()
