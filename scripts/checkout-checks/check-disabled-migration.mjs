import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {expectedGrants} from '../../marketplace/referral-grants.mjs';
const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
const sql = read('../../netlify/database/migrations/20261223010000_release2_disabled_accounts.sql');
const services = [...sql.matchAll(/\('([a-z]+)', ARRAY\[([^\]]+)\]::text\[\]\)/g)];
assert.deepEqual(services.map(x=>x[1]),['report','gateway','worker']);
for (const [,name,list] of services) {
  const grants = [...list.matchAll(/'([^']+)'/g)].map(x=>x[1]);
  assert.deepEqual(grants,expectedGrants(name).sort());
  console.log(name,grants.length,'approved grants');
}
assert.equal(sql.split('$stage$').length,3);
assert.match(sql,/END\s+\$stage\$;\s*$/);
assert.deepEqual(sql.match(/EXECUTE [^;]+;/g),[
  "EXECUTE format('CREATE ROLE %I NOLOGIN INHERIT PASSWORD NULL', acct);",
  "EXECUTE format('GRANT %I TO %I WITH ADMIN FALSE, INHERIT TRUE, SET FALSE', grp, acct);"
]);
assert.doesNotMatch(sql,/\b(LOGIN|ALTER|COMMIT|ROLLBACK|DROP|TRUNCATE)\b/i);
for(const check of ['actual IS DISTINCT FROM expected','Account already exists','NOT m.admin_option','NOT m.set_option','relrowsecurity','Account check failed']) assert(sql.includes(check));
assert.match(read('./verify-disabled-accounts.sql'),/^SELECT [^;]+;\s*$/);
console.log('Static migration checks passed');
