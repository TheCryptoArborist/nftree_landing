set -eu
umask 077
bin=${PG_FIXTURE_BIN:-/tmp/fourpg/package/native/bin}
root=$(mktemp -d /tmp/treasury-test.XXXXXXXX)
export NFTREE_TEST_SOCKET=$root
export PGPORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
cleanup() {
 if test -f "$root/data/postmaster.pid"; then
  "$bin/pg_ctl" -D "$root/data" -m fast -w stop || return 1
 fi
 python3 -c 'import os,shutil; shutil.rmtree(os.environ["NFTREE_TEST_SOCKET"])'
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=localhost' \
 -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -keyout "$root/server.key" -out "$root/server.crt" 2>"$root/key.log"
export LD_LIBRARY_PATH=$bin/../lib
"$bin/initdb" -D "$root/data" --locale=C -E UTF8 -U fixture -A trust >"$root/init.log"
cat >"$root/data/pg_hba.conf" <<'RULES'
local all fixture,netlifydb_owner trust
hostssl postgres,recovered nftree_r2_gateway_login,nftree_r2_worker_login,nftree_r2_report_login 127.0.0.1/32 scram-sha-256
RULES
cat >>"$root/data/postgresql.conf" <<CONFIG
listen_addresses='127.0.0.1'
port=$PGPORT
unix_socket_directories='$root'
password_encryption='scram-sha-256'
ssl=on
ssl_cert_file='$root/server.crt'
ssl_key_file='$root/server.key'
log_min_error_statement=panic
CONFIG
"$bin/pg_ctl" -D "$root/data" -l "$root/server.log" -w start
export SHOP_RESULTS=${SHOP_RESULTS:-../outputs/db-evidence}
export SHOP_BROWSER_HOME=${SHOP_BROWSER_HOME:-$(cat /tmp/verify-sui-home)}
python3 -u scripts/checkout-checks/automatic.py
