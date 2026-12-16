import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import handler from "../netlify/functions/nftree-referral.mjs";

test("retired public referral endpoint rejects both registration and claims", async () => {
  for (const action of ["challenge", "claim"]) {
    const response = await handler(new Request("https://nftree.net/api/nftree-referral", {
      method: "POST",
      body: JSON.stringify({ action, referralCode: "mischief-finance" }),
    }));
    assert.equal(response.status, 410);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

test("retired ambassador page assets are gone and old links redirect to the shop", () => {
  for (const path of [
    "../public/r/mischief-finance/index.html",
    "../public/r/mischief-finance/ambassador.js",
    "../public/assets/mischief-finance-logo.jpg",
  ]) assert.equal(existsSync(new URL(path, import.meta.url)), false);
  const config = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
  for (const path of ["/r/mischief-finance", "/r/mischief-finance/", "/r/mischief-finance/*"]) {
    assert.ok(config.includes(`from = "${path}"\n  to = "/mint"\n  status = 301\n  force = true`));
  }
  const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.ok(!app.includes("mischief-finance") && !app.includes("/api/nftree-referral"));
  assert.ok(app.includes("walletModule.mintWithConnectedWallet("));
});
