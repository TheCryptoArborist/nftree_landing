import {pilotBuyer} from '/marketplace/pool-pilot.js';
import {trackPoolSales,receiptControl,pendingSale} from '/marketplace/pool-capture.js';
import { reviewMint } from '/marketplace/pool-mint.js';
import { tradeportLink, suiPrice } from "/grove-market.js";
import { setGroveWallet } from "/grove.js";
import { ALLOWED_REFERRAL_CODE, readStoredReferral } from "/referral-storage.js";
import { clearPreparedReferralClaim, prepareReferralClaim } from "/referral-preflight.js";
import { nextPendingClaim, ReferralRequestError, shouldRetryReferral } from "/referral-retry.js";

import { readTradePort, watchTradePort } from "/marketplace/port-feed.js";
const SALE_POOL_API_URL = "/api/nftree-sale-pools";
const COLLECTION_URL =
  "https://www.tradeport.xyz/sui/collection/0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT?tab=items";
const LATEST_PACKAGE_ID = "0x79459345a7abde29c4763c97c65f8f48b9e9878dc077ea7ab57c0ad7d585c736";
const MINT_CONFIG_ID = "0xe83616020f61f73b30c40fd3f888ed397626afd071bd4666374c306d8e98b06b";
const MINT_PRICE_MIST = "25000000000";
const GAS_WARNING_BUFFER_MIST = "100000000";
const DEBUG_MINT = new URLSearchParams(window.location.search).get("debugMint") === "1";
const REFERRAL_STORAGE_KEY = "nftreeReferral";
const REFERRAL_PENDING_KEY = "nftreePendingReferralClaims";
const CONNECTED_WALLET_STORAGE_KEY = "nftreeConnectedWallet";
const REFERRAL_NAMES = Object.freeze({
  "mischief-finance": "Mischief Finance",
});
const MINT_MESSAGES = Object.freeze({
  walletDisconnected: "Wallet disconnected.",
  connectBeforeMinting: "Connect a Sui wallet before buying.",
  mintPreview25Sui: "You are about to buy the next available NFTree for 25 SUI.",
  checkingBalance: "Checking SUI balance.",
  balanceUnavailable: "Could not confirm SUI balance. You may still try minting.",
  gasWarning: "You have 25 SUI, but may need extra SUI for gas.",
  salePoolFailed: "Sale pool data failed to load.",
  noActivePool: "No active NFTree sale pool found.",
  insufficientSui: "Insufficient SUI for NFTree mint. You need 25 SUI plus gas.",
  walletSigningCancelled: "Wallet signing was cancelled.",
  unsupportedSigning: "Wallet does not support Sui transaction signing.",
});

const fallbackListings = [
  {
    name: "Tree NFT #231",
    nftreeNumber: 231,
    rarity: "Mythic",
    imageUrl: "https://black-persistent-capybara-279.mypinata.cloud/ipfs/bafybeifjez2v5nf4i3trjf3xelx2rhgy3ggybqrsd6bsswpv2mesifasyi/231.jpg",
  },
  {
    name: "Tree NFT #301",
    nftreeNumber: 301,
    rarity: "Rare",
    priceLabel: "TradePort",
    imageUrl:
      "https://black-persistent-capybara-279.mypinata.cloud/ipfs/bafybeibcs6wmqckyw2xmsl3u2m6si2uww5orz4l6ewbmio5scmllvux7le/301.jpg",
    tradeportUrl: COLLECTION_URL,
  },
  {
    name: "Tree NFT #333",
    nftreeNumber: 333,
    rarity: "Mythic",
    priceLabel: "TradePort",
    imageUrl:
      "https://black-persistent-capybara-279.mypinata.cloud/ipfs/bafybeibcs6wmqckyw2xmsl3u2m6si2uww5orz4l6ewbmio5scmllvux7le/333.jpg",
    tradeportUrl: COLLECTION_URL,
  },
  {
    name: "Tree NFT #377",
    nftreeNumber: 377,
    rarity: "Mythic",
    priceLabel: "TradePort",
    imageUrl:
      "https://black-persistent-capybara-279.mypinata.cloud/ipfs/bafybeibcs6wmqckyw2xmsl3u2m6si2uww5orz4l6ewbmio5scmllvux7le/377.jpg",
    tradeportUrl: COLLECTION_URL,
  },
];

const fallbackSalePoolStatus = {
  latestPackageId: LATEST_PACKAGE_ID,
  mintConfigId: MINT_CONFIG_ID,
  mintPriceMist: MINT_PRICE_MIST,
  treasury: "0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08",
  totalAvailable: 3515,
  activePoolLabel: "Pool 1",
  activePoolId: "0x8cb91464eec7ada1af801a439207647d78de66bc0d4f124d6437091745a0163a",
  pools: [
    {
      label: "Pool 1",
      description: "Primary NFTree sale pool",
      poolId: "0x8cb91464eec7ada1af801a439207647d78de66bc0d4f124d6437091745a0163a",
      count: 1072,
    },
    {
      label: "Pool 2",
      description: "NFTree sale pool",
      poolId: "0xedd6b2d96968197bc121ad7bed064a43b5ad7d84cbb8b7c00d8fd78bea3e2e4d",
      count: 863,
    },
    {
      label: "Pool 3",
      description: "NFTree sale pool",
      poolId: "0xed43f2ffb52ef542ea2cfccd0358431923460fec8ef659febda111614e20457a",
      count: 900,
    },
    {
      label: "Pool 4",
      description: "Current NFTree expansion pool",
      poolId: "0xfa7b71037b2a8a6bbe36b6cfbccca629f698c767aeb9dad603a0c655adf4de2a",
      count: 680,
    },
  ],
  source: "last-verified",
};

const state = {
  listings: [],
  rarity: "all",
  search: "",
  wallets: [],
  selectedWallet: "",
  connectedWallet: "",
  connectedAddress: "",
  balanceAccount: "",
  balanceBranch: "idle",
  balanceError: "",
  balanceLabel: "",
  balanceMist: "",
  balanceRequestId: 0,
  balanceStatus: "idle",
  isConnecting: false,
  isDisconnecting: false,
  isMinting: false,
  isRestoringWallet: false,
  referralCode: "",
  referralName: "",
  salePoolsLoaded: false,
  salePoolStatus: fallbackSalePoolStatus,
};

const elements = {
  activePoolLabel: document.querySelector("#activePoolLabel"),
  backToTopButton: document.querySelector("#backToTopButton"),
  floorPrice: document.querySelector("#floorPrice"),
  listedCount: document.querySelector("#listedCount"),
  listingGrid: document.querySelector("#listingGrid"),
  listingSearch: document.querySelector("#listingSearch"),
  listingStatus: document.querySelector("#listingStatus"),
  mintContractStatus: document.querySelector("#mintContractStatus"),
  mintPoolCount: document.querySelector("#mintPoolCount"),
  mintPriceLabel: document.querySelector("#mintPriceLabel"),
  refreshListings: document.querySelector("#refreshListings"),
  referralSummary: document.querySelector("#referralSummary"),
  salePoolCount: document.querySelector("#salePoolCount"),
  salePoolGrid: document.querySelector("#salePoolGrid"),
  saleMintNowButton: document.querySelector("#saleMintNowButton"),
  tradeportCollection: document.querySelector("#tradeportCollection"),
  selectedWalletLabel: document.querySelector("#selectedWalletLabel"),
  walletBalanceSummary: document.querySelector("#walletBalanceSummary"),
  walletConnectedSummary: document.querySelector("#walletConnectedSummary"),
  walletConnectButton: document.querySelector("#walletConnectButton"),
  walletDisconnectButton: document.querySelector("#walletDisconnectButton"),
  walletOptions: document.querySelector("#walletOptions"),
  walletPickerStatus: document.querySelector("#walletPickerStatus"),
  walletPickerModal: document.querySelector("#walletPickerModal"),
  walletModalOptions: document.querySelector("#walletModalOptions"),
  walletModalStatus: document.querySelector("#walletModalStatus"),
  walletModalDialog: document.querySelector(".wallet-dialog"),
  mintSection: document.querySelector("#mint"),
  mintFocusCard: document.querySelector("#mintFlow"),
  mintRouteLinks: document.querySelectorAll("[data-mint-route-link]"),
  mintTriggers: document.querySelectorAll("[data-mint-trigger]"),
};

let walletChangeUnsubscribe = () => {};
let mintRouteFocusTimeout = 0;
let walletRestoreAttempted = false;
let walletRestoreAwaitingRegistration = false;
let walletRestoreLateAttempted = false;
let walletRestorePromise = null;

function setStatus(message, isError = false) {
  elements.listingStatus.textContent = message;
  elements.listingStatus.classList.toggle("error", isError);
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function shortId(value) {
  const id = String(value || "");
  if (id.length <= 14) return id;
  return `${id.slice(0, 8)}...${id.slice(-6)}`;
}

function shortenAddress(address) {
  const value = String(address || "");
  if (value.length <= 14) return value;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function errorDebugDetails(error) {
  if (!error) return {};
  return {
    name: error.name || "",
    message: error.message || String(error),
    code: error.code || "",
    cause: error.cause ? String(error.cause?.message || error.cause) : "",
    stack: error.stack || "",
    digest: error.digest || "",
  };
}

function debugMint(label, details = {}) {
  if (!DEBUG_MINT) return;
  console.info("[NFTree mint debug]", label, details);
}

function formatInteger(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number.toLocaleString("en-US") : "0";
}

function formatMistAsSui(value) {
  const mist = BigInt(String(value || "0"));
  const whole = mist / 1_000_000_000n;
  const fraction = mist % 1_000_000_000n;
  if (fraction === 0n) return `${whole.toLocaleString("en-US")} SUI`;
  const fractionText = fraction.toString().padStart(9, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}.${fractionText.slice(0, 4)} SUI`;
}

function mistBigInt(value) {
  try {
    return BigInt(String(value || "0"));
  } catch {
    return 0n;
  }
}

function mintPreviewMessage(priceLabel) {
  return priceLabel === "25 SUI" ? MINT_MESSAGES.mintPreview25Sui : `You are about to buy the next available NFTree for ${priceLabel}.`;
}

function suiExplorerTxUrl(digest) {
  return `https://suiexplorer.com/txblock/${encodeURIComponent(digest)}?network=mainnet`;
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function readStoredWalletConnection() {
  try {
    const payload = JSON.parse(window.localStorage.getItem(CONNECTED_WALLET_STORAGE_KEY) || "{}");
    const walletName = String(payload.walletName || "");
    const accountAddress = String(payload.accountAddress || "");
    if (!walletName || !accountAddress) return null;
    return { accountAddress, walletName };
  } catch {
    return null;
  }
}

function saveWalletConnection(walletName, accountAddress) {
  if (!walletName || !accountAddress) return;
  try {
    window.localStorage.setItem(
      CONNECTED_WALLET_STORAGE_KEY,
      JSON.stringify({
        accountAddress,
        connectedAt: new Date().toISOString(),
        sourcePath: window.location.pathname,
        walletName,
      }),
    );
  } catch {}
}

function clearStoredWalletConnection() {
  try {
    window.localStorage.removeItem(CONNECTED_WALLET_STORAGE_KEY);
  } catch {}
}

function normalizeReferralCode(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function referralNameFromCode(code) {
  return REFERRAL_NAMES[code] || "";
}

function saveReferral(code, name) {
  const payload = {
    code,
    name,
    sourcePath: window.location.pathname,
    savedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(payload));
  } catch {}

  document.cookie = `nftreeReferral=${encodeURIComponent(code)}; path=/; max-age=2592000; SameSite=Lax`;
}

function renderReferralState() {
  // Referral attribution remains active, but ambassador compensation is not public shop copy.
  if (!elements.referralSummary) return;
  elements.referralSummary.hidden = true;
  elements.referralSummary.textContent = "";
}

function captureReferralSource() {
  const params = new URLSearchParams(window.location.search);
  const requestedCode = normalizeReferralCode(params.get("ref") || params.get("ambassador") || "");
  const code = requestedCode === ALLOWED_REFERRAL_CODE ? requestedCode : "";
  const stored = code ? null : readStoredReferral();
  const referralCode = code || stored?.code || "";
  const referralName = referralNameFromCode(referralCode);

  state.referralCode = referralCode;
  state.referralName = referralName;

  if (referralCode && code) saveReferral(referralCode, referralName);
  renderReferralState();
}

async function referralRequest(body) {
  let response;
  try {
    response = await fetch("/api/nftree-referral", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new ReferralRequestError(error instanceof Error ? error.message : "Referral service is unavailable.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new ReferralRequestError("Referral service returned an invalid response.", response.status || 503);
  }
  if (!response.ok) throw new ReferralRequestError(payload.error || "Referral attribution was not saved.", response.status);
  return payload;
}

function pendingReferralClaims() {
  try {
    const claims = JSON.parse(window.localStorage.getItem(REFERRAL_PENDING_KEY) || "[]");
    return Array.isArray(claims) ? claims : [];
  } catch {
    return [];
  }
}

function savePendingReferralClaims(claims) {
  try {
    window.localStorage.setItem(REFERRAL_PENDING_KEY, JSON.stringify(claims));
  } catch {}
}

async function recordReferralWithRetry(claim, attempts = 3) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await referralRequest(claim);
    } catch (error) {
      lastError = error;
      if (!shouldRetryReferral(error)) throw error;
      if (attempt + 1 < attempts) await wait(500 * (2 ** attempt));
    }
  }
  throw lastError;
}

async function retryPendingReferralClaims() {
  const pending = pendingReferralClaims();
  if (!pending.length) return;
  const remaining = [];
  const now = Date.now();
  for (const claim of pending) {
    if (Number(claim.nextAttemptAt || 0) > now) {
      remaining.push(claim);
      continue;
    }
    try {
      await recordReferralWithRetry(claim, 1);
    } catch (error) {
      if (shouldRetryReferral(error)) {
        const retried = nextPendingClaim(claim, now);
        if (retried) remaining.push(retried);
      }
    }
  }
  savePendingReferralClaims(remaining);
}

function isMintRoute(pathname = window.location.pathname) {
  return pathname.replace(/\/+$/, "") === "/mint";
}

function focusMintSection({ updateHash = false } = {}) {
  const section = elements.mintSection;
  const focusTarget = elements.mintFocusCard || section;
  if (!section || !focusTarget) return;

  if (updateHash && window.location.hash !== "#mint") {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#mint`);
  }

  window.requestAnimationFrame(() => {
    focusTarget.focus({ preventScroll: true });
    const header = document.querySelector(".site-header");
    if (header) section.style.scrollMarginTop = Math.max(96, header.offsetHeight + 26) + "px";
    section.scrollIntoView({ behavior: "smooth", block: "start" });
    window.clearTimeout(mintRouteFocusTimeout);
    focusTarget.classList.remove("is-route-focused");
    window.requestAnimationFrame(() => {
      focusTarget.classList.add("is-route-focused");
      mintRouteFocusTimeout = window.setTimeout(() => focusTarget.classList.remove("is-route-focused"), 1800);
    });
  });
}

function focusMintRouteIfNeeded() {
  if (isMintRoute()) {
    focusMintSection({ updateHash: window.location.hash !== "#mint" });
  }
}

function updateBackToTopButton() {
  if (!elements.backToTopButton) return;
  elements.backToTopButton.hidden = window.scrollY < 640;
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function salePoolRange(pool) {
  if (!pool.firstNumber || !pool.lastNumber) return "No numbered NFTrees";
  if (pool.firstNumber === pool.lastNumber) return `#${pool.firstNumber}`;
  return `#${pool.firstNumber} - #${pool.lastNumber}`;
}

function listingMatches(listing) {
  const query = state.search.trim().toLowerCase();
  const rarityMatches = state.rarity === "all" || listing.rarity === state.rarity;
  if (!rarityMatches) return false;
  if (!query) return true;

  const haystack = [
    listing.name,
    listing.rarity,
    listing.priceLabel,
    listing.nftreeNumber ? `#${listing.nftreeNumber}` : "",
    listing.nftreeNumber || "",
  ]
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

const SALE_POOL_RARITY_ORDER = ["Common", "Rare", "Epic", "Legendary", "Mythic", "One of One"];

function normalizeSalePoolRarity(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

  if (!normalized) return "Other / Unranked";
  if (["1 of 1", "one of one", "oneofone", "1/1"].includes(normalized)) return "One of One";

  const known = SALE_POOL_RARITY_ORDER.find((rarity) => rarity.toLowerCase() === normalized);
  if (known) return known;
  return normalized.replace(/\b\w/g, (character) => character.toUpperCase());
}

function salePoolRarityInventory(pools, reportedTotal) {
  const counts = new Map(SALE_POOL_RARITY_ORDER.map((rarity) => [rarity, 0]));
  let countedTotal = 0;
  let hasBreakdown = false;

  for (const pool of pools) {
    const breakdown = pool?.rarityBreakdown;
    if (!breakdown || typeof breakdown !== "object") continue;
    hasBreakdown = true;

    for (const [rawRarity, rawCount] of Object.entries(breakdown)) {
      const numericCount = Number(rawCount);
      const count = Number.isFinite(numericCount) && numericCount > 0 ? Math.trunc(numericCount) : 0;
      const rarity = normalizeSalePoolRarity(rawRarity);
      counts.set(rarity, (counts.get(rarity) || 0) + count);
      countedTotal += count;
    }
  }

  const numericReportedTotal = Number(reportedTotal);
  const apiTotal = Number.isFinite(numericReportedTotal) && numericReportedTotal > 0
    ? Math.trunc(numericReportedTotal)
    : 0;
  let total = apiTotal || countedTotal;

  if (hasBreakdown && total > countedTotal) {
    counts.set("Other / Unranked", (counts.get("Other / Unranked") || 0) + (total - countedTotal));
    countedTotal = total;
  } else if (hasBreakdown && countedTotal > total) {
    console.warn("NFTree rarity inventory exceeded the reported sale-pool total; using the reconciled rarity total.");
    total = countedTotal;
  }

  return { counts, hasBreakdown, total };
}

function renderSalePoolRarityInventory(pools, reportedTotal) {
  const { counts, hasBreakdown, total } = salePoolRarityInventory(pools, reportedTotal);

  if (!hasBreakdown) {
    return {
      total,
      markup: `
        <article class="sale-pool-card sale-pool-rarity-card sale-pool-rarity-unavailable">
          <div>
            <span>Rarity inventory</span>
            <strong>Temporarily unavailable</strong>
          </div>
          <small>The grand total above remains the latest available inventory count.</small>
        </article>
      `,
    };
  }

  const extras = [...counts.keys()]
    .filter((rarity) => !SALE_POOL_RARITY_ORDER.includes(rarity) && Number(counts.get(rarity) || 0) > 0)
    .sort((left, right) => left.localeCompare(right));
  const orderedRarities = [...SALE_POOL_RARITY_ORDER, ...extras];
  const markup = orderedRarities
    .map((rarity) => {
      const count = Number(counts.get(rarity) || 0);
      return `
        <article class="sale-pool-card sale-pool-rarity-card" data-rarity="${escapeHtml(rarity)}">
          <div>
            <span>${escapeHtml(rarity)}</span>
            <strong>${formatInteger(count)}</strong>
          </div>
          <small>available</small>
        </article>
      `;
    })
    .join("");

  return { markup, total };
}

function renderListingCard(listing) {
  const title = escapeHtml(listing.name || "NFTree");
  const rarity = escapeHtml(listing.rarity || "Unranked");
  const imageUrl = escapeHtml(listing.imageUrl || "");
  const numberLabel = listing.nftreeNumber ? `#${escapeHtml(listing.nftreeNumber)}` : "NFTree";
  const priceLabel = escapeHtml(listing.priceLabel || "Open");
  const link = escapeHtml(tradeportLink({nftree:true, id:listing.nftObjectId}) || COLLECTION_URL);

  return `
    <article class="listing-card">
      <div class="listing-media">
        ${imageUrl ? `<img src="${imageUrl}" alt="${title} artwork" loading="lazy" />` : ""}
        <span class="rarity-badge">${rarity}</span>
      </div>
      <div class="listing-body">
        <h3 class="listing-title">${title}</h3>
        <div class="listing-meta">
          <span>${numberLabel}</span>
          <span>${rarity}</span>
        </div>
        ${listing.priceMist ? `<p class="price-line">${priceLabel}</p>
        <details class="market-details">
          <summary>Listing details</summary>
          <p>Seller · ${escapeHtml(listing.owner || "Unavailable")}</p>
          <p>Object ID · ${escapeHtml(listing.nftObjectId || "Unavailable")}</p>
          <p>External sale · No referral. Verify price and fees on TradePort.</p>
        </details>` : '<p class="art-label">Featured artwork</p>'}
        <a class="button button-secondary" href="${link}" rel="noreferrer" target="_blank">${listing.priceMist ? "Buy on TradePort" : "View collection"}</a>
      </div>
    </article>
  `;
}

function applySalePools(payload, live = true) {
  const pools = Array.isArray(payload?.pools) ? payload.pools : [];
  const safePayload = pools.length ? payload : fallbackSalePoolStatus;
  const safePools = pools.length ? pools : fallbackSalePoolStatus.pools;
  const loadError = payload?.error ? String(payload.error) : "";
  const totalAvailable =
    Number(safePayload.totalAvailable) ||
    safePools.reduce((total, pool) => total + Number(pool.count || 0), 0);
  const activePool = safePools.find((pool) => pool.poolId === safePayload.activePoolId) || safePools.find((pool) => Number(pool.count || 0) > 0);

  state.salePoolStatus = {
    ...safePayload,
    pools: safePools,
    totalAvailable,
    activePoolId: activePool?.poolId || "",
    activePoolLabel: activePool?.label || "",
  };
  state.salePoolsLoaded = true;

  const priceLabel = formatMistAsSui(safePayload.mintPriceMist || MINT_PRICE_MIST);
  const rarityInventory = renderSalePoolRarityInventory(safePools, totalAvailable);
  const displayTotal = rarityInventory.total || totalAvailable;

  if (elements.mintPoolCount) {
    elements.mintPoolCount.textContent = displayTotal ? formatInteger(displayTotal) : "No pool inventory";
  }
  if (elements.mintPriceLabel) elements.mintPriceLabel.textContent = priceLabel;
  if (elements.salePoolCount) elements.salePoolCount.textContent = displayTotal ? formatInteger(displayTotal) : "0";
  if (elements.activePoolLabel) elements.activePoolLabel.textContent = activePool?.label || "No active pool";
  if (elements.salePoolGrid) {
    elements.salePoolGrid.classList.add("sale-pool-rarity-grid");
    elements.salePoolGrid.innerHTML = rarityInventory.markup;
  }
  const poolHint = activePool
    ? `${activePool.label} ready | ${priceLabel} mint`
    : "No sale pool with inventory is available right now.";
  elements.mintContractStatus.textContent = live
    ? poolHint
    : `${MINT_MESSAGES.salePoolFailed} Last verified: ${poolHint}`;
  debugMint("Active sale pool selected", {
    live,
    loadError,
    totalAvailable,
    activePoolId: activePool?.poolId || "",
    activePoolLabel: activePool?.label || "",
    mintConfigId: state.salePoolStatus.mintConfigId || "",
    mintPriceMist: state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST,
    transactionTarget: `${state.salePoolStatus.latestPackageId || LATEST_PACKAGE_ID}::collection::purchase`,
  });
  updateMintButtons();
}

const marketMax = document.querySelector("#marketMax");
const marketOrder = document.querySelector("#marketOrder");
const marketMore = document.querySelector("#marketMore");
let marketLimit = 16;
function renderListings(expand = false) {
  marketLimit = expand === true ? marketLimit + 16 : 16;
  const value = marketMax.value;
  const [whole, fraction = ""] = value.split(".");
  const max = /^\d+(\.\d{0,9})?$/.test(value) ? BigInt(whole+fraction.padEnd(9,"0")) : null;
  const visibleListings = state.listings.filter(listing => listingMatches(listing)
    && (max === null || (listing.priceMist && BigInt(listing.priceMist) <= max)));
  if (marketOrder.value === "serial") visibleListings.sort((a,b)=>a.nftreeNumber-b.nftreeNumber);
  else if (marketOrder.value) visibleListings.sort((a,b)=>
    (marketOrder.value === "low" ? 1 : -1)*Number(BigInt(a.priceMist || 0)-BigInt(b.priceMist || 0)));
  marketMore.hidden = visibleListings.length <= marketLimit;

  if (!visibleListings.length) {
    elements.listingGrid.innerHTML = `
      <div class="empty-state">
        <strong>No NFTrees match that filter.</strong>
        Adjust the search or open the full TradePort collection.
      </div>
    `;
    return;
  }

  elements.listingGrid.innerHTML = visibleListings.slice(0,marketLimit).map(renderListingCard).join("");
}

function applyListings(payload) {
  const listings = Array.isArray(payload?.listings) ? payload.listings : [];
  state.listings = listings.length ? listings : fallbackListings;
  for (const control of [marketMax, marketOrder]) {
    control.disabled = !listings.length;
    if (control.disabled) control.value = "";
  }
  elements.tradeportCollection.href = payload?.collectionUrl || COLLECTION_URL;

  if (listings.length) {
    const when = payload.fetchedAt ? new Date(payload.fetchedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    setStatus(`Showing ${listings.length} TradePort listing${listings.length === 1 ? "" : "s"}${when ? ` checked at ${when}` : ""}.`);
  } else {
    setStatus(payload.unavailable
      ? "Live prices unavailable. These are artwork previews. Check availability on TradePort."
      : "No active listings returned. Explore featured artwork below.");
  }

  renderListings();
}

async function loadListings() {
  setStatus("Loading current TradePort listings.");
  elements.refreshListings.disabled = true;
  elements.refreshListings.setAttribute("aria-busy", "true");

  try {
    const payload = await readTradePort();
    for (const item of payload.listings) item.priceLabel = suiPrice(item.priceMist);
    applyListings(payload);
  } catch (error) {
    applyListings({ listings: [], unavailable: true });
    console.warn(error);
  } finally {
    elements.refreshListings.disabled = false;
    elements.refreshListings.removeAttribute("aria-busy");
  }
}

async function loadSalePools() {
  try {
    const response = await fetch(`${SALE_POOL_API_URL}?t=${Date.now()}`, { headers: { accept: "application/json" } });
    const contentType = response.headers.get("content-type") || "";
    const bodyText = await response.text();
    let payload = {};

    if (!contentType.toLowerCase().includes("application/json")) {
      debugMint("Sale pool API returned non-JSON", {
        status: response.status,
        contentType,
        bodyStart: bodyText.slice(0, 240),
      });
      throw new Error(MINT_MESSAGES.salePoolFailed);
    }

    try {
      payload = bodyText ? JSON.parse(bodyText) : {};
    } catch (error) {
      debugMint("Sale pool API JSON parse failed", errorDebugDetails(error));
      throw new Error(MINT_MESSAGES.salePoolFailed);
    }

    debugMint("Sale pool API response", {
      status: response.status,
      ok: response.ok,
      contentType,
      payload,
    });

    if (!response.ok || payload.error) throw new Error(payload.error || MINT_MESSAGES.salePoolFailed);
    applySalePools(payload, true);
  } catch (error) {
    debugMint("Sale pool API failed", errorDebugDetails(error));
    applySalePools({ ...fallbackSalePoolStatus, error: error?.message || MINT_MESSAGES.salePoolFailed }, false);
    console.warn(error);
  }
}

document.querySelectorAll(".filter-button").forEach((button) => {
  button.addEventListener("click", () => {
    state.rarity = button.dataset.rarity || "all";
    document.querySelectorAll(".filter-button").forEach((item) => item.classList.toggle("is-active", item === button));
    renderListings();
  });
});

elements.listingSearch.addEventListener("input", (event) => {
  state.search = event.currentTarget.value;
  renderListings();
});

marketMax.addEventListener("input", () => renderListings());
marketOrder.addEventListener("change", () => renderListings());
marketMore.addEventListener("click", () => renderListings(true));
document.querySelector("#marketClear").addEventListener("click", () => {
  state.search = elements.listingSearch.value = marketMax.value = marketOrder.value = "";
  document.querySelector('[data-rarity="all"]').click();
});
const sources = document.querySelectorAll("#marketBrowse button");
let officialStatus = "Checking official inventory…";
const sourceSelected = () => document.querySelector('#marketBrowse [aria-pressed="true"]').dataset.source;
function showSource() {
  const source = sourceSelected();
  const message = document.querySelector("#marketMessage");
  document.querySelector("#marketResults").hidden = source !== "external";
  message.hidden = source === "external";
  message.textContent = source === "official" ? officialStatus :
    "Community trading is coming soon. The creator royalty is 2.5%, with no additional marketplace fee.";
  elements.refreshListings.hidden = source === "community";
}
let catalogRequest = 0;
async function loadOfficial() {
  const request = ++catalogRequest;
  const preview = document.getElementById("pausedArt");
  preview.hidden = true;
  document.getElementById("listingAvailability").hidden = false;
  elements.listedCount.textContent = elements.floorPrice.textContent = "—";
  officialStatus = "Checking official inventory…";
  document.getElementById("listingAvailability").textContent = officialStatus;
  showSource();
  try {
    const {catalogRows} = await import('/marketplace/checkout.js?v=2');
    const response = await fetch('/.netlify/functions/nftree-partners', {
      method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',redirect:'error',
      body:JSON.stringify({action:'official',network:'sui:mainnet'}),signal:AbortSignal.timeout(16000)
    });
    if (!response.ok) throw Error();
    const offers = catalogRows(await response.json());
    if (request !== catalogRequest) return;
    // Match the marketplace’s read-only custody check for an empty catalog.
    let paused;
    if (!offers.length) {
      const {pausedListing} = await import("/marketplace/paused-listing.js?v=2");
      paused = await pausedListing();
      if (request !== catalogRequest) return;
      offers.push(paused);
    }
    const floor = offers.reduce((low,x)=>low===null || BigInt(x.price)<BigInt(low) ? x.price : low,null);
    elements.listedCount.textContent = String(offers.length);
    elements.floorPrice.textContent = suiPrice(floor) || "—";
    officialStatus = "Browse official prices and artwork in the marketplace. Payments are disabled.";
    if (paused) {
      preview.querySelector("strong").textContent = `NFTree #${paused.number} · ${suiPrice(paused.price)}`;
      const image = preview.querySelector("img");
      const src = String(paused.image).replace("ipfs://", "https://gateway.pinata.cloud/ipfs/");
      image.hidden = true;
      if (/^https:\/\/(?:gateway\.pinata\.cloud|[a-z0-9-]+\.mypinata\.cloud|ipfs\.io)\/ipfs\/[a-zA-Z0-9]+\/2501\.jpg$/.test(src)) {
        image.onload = () => { image.hidden = false; };
        image.src = src;
      }
      preview.hidden = false;
      officialStatus = "Opening soon. Preview NFTree #2501 in the marketplace.";
    }
  } catch {
    if (request !== catalogRequest) return;
    elements.listedCount.textContent = elements.floorPrice.textContent = "—";
    officialStatus = "Official inventory unavailable. Refresh to retry.";
  }
  const availability = document.getElementById('listingAvailability');
  availability.textContent = officialStatus;
  availability.hidden = !preview.hidden;
  showSource();
}
for (const button of sources) button.addEventListener("click", () => {
  for (const other of sources) other.setAttribute("aria-pressed", String(other === button));
  showSource();
  if (button.dataset.source === 'external' && !elements.refreshListings.disabled) loadListings();
});
elements.refreshListings.addEventListener("click", () => sourceSelected()==='external' ? loadListings() : loadOfficial());


function walletInitial(walletName) {
  const compact = String(walletName || "Wallet").replace(/\s+wallet\b/i, "").trim();
  if (/^sui$/i.test(compact)) return "SUI";
  return compact.slice(0, 2).toUpperCase() || "W";
}

function displayWalletName(walletName) {
  return String(walletName || "Wallet").replace(/\s+wallet\b/i, "").trim() || "Wallet";
}

function normalizedWalletName(walletName) {
  return String(walletName || "")
    .toLowerCase()
    .replace(/\s+wallet\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function preferredWalletRank(walletName) {
  const normalized = normalizedWalletName(walletName);
  if (normalized.includes("slush")) return 0;
  if (normalized.includes("phantom")) return 1;
  if (normalized.includes("nightly")) return 2;
  return 10;
}

function orderedWallets(wallets) {
  return Array.from(wallets || []).sort((left, right) => {
    const leftName = String(left?.name || "");
    const rightName = String(right?.name || "");
    const rankDifference = preferredWalletRank(leftName) - preferredWalletRank(rightName);
    if (rankDifference) return rankDifference;
    return leftName.localeCompare(rightName);
  });
}

function walletIconMarkup(wallet) {
  const walletName = String(wallet?.name || "Sui wallet");
  const walletIcon = typeof wallet?.icon === "string" ? wallet.icon.trim() : "";
  const initial = walletInitial(walletName);

  if (!walletIcon) {
    return `<span class="wallet-icon wallet-icon-fallback" aria-hidden="true">${escapeHtml(initial)}</span>`;
  }

  return `
    <span class="wallet-icon wallet-icon-image" aria-hidden="true" data-wallet-initial="${escapeHtml(initial)}">
      <img src="${escapeHtml(walletIcon)}" alt="" loading="lazy" referrerpolicy="no-referrer" />
    </span>
  `;
}

function activateWalletIconFallbacks(container) {
  container?.querySelectorAll(".wallet-icon-image img").forEach((image) => {
    image.addEventListener(
      "error",
      () => {
        const icon = image.closest(".wallet-icon-image");
        if (!icon) return;
        icon.classList.remove("wallet-icon-image");
        icon.classList.add("wallet-icon-fallback");
        icon.textContent = icon.dataset.walletInitial || "W";
      },
      { once: true },
    );
  });
}

function walletErrorMessage(error, fallback) {
  const message = error instanceof Error ? error.message : String(error || "");
  if (/reject|denied|cancel|closed/i.test(message)) {
    return "Wallet connection was rejected. No mint transaction was started.";
  }
  if (/not detected/i.test(message)) {
    return "That Sui wallet was not detected in this browser.";
  }
  return message || fallback;
}

function mintErrorMessage(error, fallback) {
  const message = error instanceof Error ? error.message : String(error || "");
  if (/reject|denied|cancel|closed/i.test(message)) {
    return `${MINT_MESSAGES.walletSigningCancelled} No mint transaction was submitted.`;
  }
  if (/not connected/i.test(message)) {
    return MINT_MESSAGES.connectBeforeMinting;
  }
  if (error?.code === "NFTREE_INSUFFICIENT_SUI" || /InsufficientCoinBalance|does not have enough|split across smaller/i.test(message)) {
    return message ? `${MINT_MESSAGES.insufficientSui} ${message}` : MINT_MESSAGES.insufficientSui;
  }
  if (/does not support|cannot mint|cannot submit|incompatible/i.test(message)) {
    return `${MINT_MESSAGES.unsupportedSigning} Switch to a Sui wallet that supports transaction signing.`;
  }
  return message || fallback;
}

function getWalletModule() {
  if (!window.NFTreeWalletMint) {
    throw new Error("The NFTree wallet module is still loading. Refresh the page and try again.");
  }
  return window.NFTreeWalletMint;
}

function setWalletStatus(message, mode = "") {
  elements.walletPickerStatus.textContent = message;
  elements.walletPickerStatus.classList.toggle("is-ready", mode === "ready");
  elements.walletPickerStatus.classList.toggle("is-connecting", mode === "connecting");
  elements.walletPickerStatus.classList.toggle("is-error", mode === "error");
}

function setModalStatus(message, mode = "") {
  elements.walletModalStatus.textContent = message;
  elements.walletModalStatus.classList.toggle("is-error", mode === "error");
  elements.walletModalStatus.classList.toggle("is-ready", mode === "ready");
}

function activeSalePool() {
  const pools = Array.isArray(state.salePoolStatus?.pools) ? state.salePoolStatus.pools : [];
  return (
    pools.find((pool) => pool.poolId === state.salePoolStatus.activePoolId && Number(pool.count || 0) > 0) ||
    pools.find((pool) => Number(pool.count || 0) > 0)
  );
}

function classifySuiBalance(balanceMist) {
  const balance = mistBigInt(balanceMist);
  const mintPrice = mistBigInt(state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST);
  const gasBuffer = mistBigInt(GAS_WARNING_BUFFER_MIST);
  const balanceSui = formatMistAsSui(balance);
  let branch = "enough";
  let message = `SUI balance: ${balanceSui}.`;
  let blockedByInsufficientFunds = false;

  if (balance < mintPrice) {
    branch = "insufficient";
    message = `SUI balance: ${balanceSui}. ${MINT_MESSAGES.insufficientSui}`;
    blockedByInsufficientFunds = true;
  } else if (balance < mintPrice + gasBuffer) {
    branch = "gas-warning";
    message = `SUI balance: ${balanceSui}. ${MINT_MESSAGES.gasWarning}`;
  }

  return {
    balanceMist: balance.toString(),
    balanceSui,
    blockedByInsufficientFunds,
    branch,
    message,
    mintPriceMist: mintPrice.toString(),
  };
}

function balanceDebugState() {
  return {
    connectedWallet: state.connectedWallet,
    accountAddress: state.balanceAccount || state.connectedAddress,
    balanceStatus: state.balanceStatus,
    balanceBranch: state.balanceBranch,
    balanceMist: state.balanceMist,
    balanceSui: state.balanceLabel,
    mintPriceMist: state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST,
    gasWarningBufferMist: GAS_WARNING_BUFFER_MIST,
    blockedByInsufficientFunds: state.balanceStatus === "insufficient",
  };
}

function currentBalanceState() {
  return {
    ...balanceDebugState(),
    readyToAttemptMint:
      !state.connectedAddress ||
      state.balanceStatus === "enough" ||
      state.balanceStatus === "gas-warning" ||
      state.balanceStatus === "unknown",
  };
}

function renderBalanceState() {
  const element = elements.walletBalanceSummary;
  if (!element) return;

  element.classList.remove("is-ready", "is-warning", "is-error");

  if (!state.connectedAddress || state.balanceStatus === "idle") {
    element.textContent = "";
    element.hidden = true;
    return;
  }

  element.hidden = false;

  if (state.balanceStatus === "loading") {
    element.textContent = MINT_MESSAGES.checkingBalance;
    element.classList.add("is-warning");
    return;
  }

  if (state.balanceStatus === "unknown") {
    element.textContent = MINT_MESSAGES.balanceUnavailable;
    element.classList.add("is-warning");
    return;
  }

  if (state.balanceStatus === "insufficient") {
    element.textContent = `SUI balance: ${state.balanceLabel || "0 SUI"}. ${MINT_MESSAGES.insufficientSui}`;
    element.classList.add("is-error");
    return;
  }

  if (state.balanceStatus === "gas-warning") {
    element.textContent = `SUI balance: ${state.balanceLabel}. ${MINT_MESSAGES.gasWarning}`;
    element.classList.add("is-warning");
    return;
  }

  element.textContent = `SUI balance: ${state.balanceLabel}.`;
  element.classList.add("is-ready");
}

function clearBalanceState() {
  state.balanceRequestId += 1;
  state.balanceAccount = "";
  state.balanceBranch = "idle";
  state.balanceError = "";
  state.balanceLabel = "";
  state.balanceMist = "";
  state.balanceStatus = "idle";
  renderBalanceState();
}

async function refreshConnectedBalance() {
  const accountAddress = state.connectedAddress;
  const walletName = state.connectedWallet;
  if (!accountAddress) {
    clearBalanceState();
    updateMintButtons();
    return;
  }

  const requestId = state.balanceRequestId + 1;
  state.balanceRequestId = requestId;
  state.balanceAccount = accountAddress;
  state.balanceBranch = "loading";
  state.balanceError = "";
  state.balanceLabel = "";
  state.balanceMist = "";
  state.balanceStatus = "loading";
  renderBalanceState();
  updateMintButtons();
  debugMint("SUI balance check started", {
    connectedWallet: walletName,
    accountAddress,
    mintPriceMist: state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST,
  });

  try {
    const walletModule = getWalletModule();
    if (typeof walletModule.getSuiBalance !== "function") {
      throw new Error("NFTree wallet balance reader is not available.");
    }

    const balance = await walletModule.getSuiBalance({ accountAddress });
    if (requestId !== state.balanceRequestId || accountAddress !== state.connectedAddress) return;

    const classified = classifySuiBalance(balance.balanceMist);
    state.balanceAccount = accountAddress;
    state.balanceBranch = classified.branch;
    state.balanceError = "";
    state.balanceLabel = classified.balanceSui;
    state.balanceMist = classified.balanceMist;
    state.balanceStatus = classified.branch === "gas-warning" ? "gas-warning" : classified.branch;
    debugMint("SUI balance check completed", {
      connectedWallet: walletName,
      accountAddress,
      balanceMist: classified.balanceMist,
      balanceSui: classified.balanceSui,
      mintPriceMist: classified.mintPriceMist,
      balanceBranch: classified.branch,
      blockedByInsufficientFunds: classified.blockedByInsufficientFunds,
    });
  } catch (error) {
    if (requestId !== state.balanceRequestId || accountAddress !== state.connectedAddress) return;

    state.balanceAccount = accountAddress;
    state.balanceBranch = "unknown";
    state.balanceError = error?.message || String(error || "");
    state.balanceLabel = "";
    state.balanceMist = "";
    state.balanceStatus = "unknown";
    debugMint("SUI balance check failed", {
      connectedWallet: walletName,
      accountAddress,
      mintPriceMist: state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST,
      balanceBranch: "unknown",
      blockedByInsufficientFunds: false,
      error: errorDebugDetails(error),
    });
  } finally {
    if (requestId === state.balanceRequestId && accountAddress === state.connectedAddress) {
      renderBalanceState();
      updateMintButtons();
    }
  }
}

function getActiveSigningState() {
  const displayConnected = Boolean(state.connectedWallet && state.connectedAddress);
  const fallback = {
    accountAddress: state.connectedAddress,
    accountExists: displayConnected,
    canSign: displayConnected,
    walletExists: displayConnected,
    walletName: state.connectedWallet,
  };

  try {
    const walletModule = window.NFTreeWalletMint;
    if (typeof walletModule?.getConnectedWalletState !== "function") {
      return {
        displayConnected,
        moduleState: fallback,
        signingAccountAddress: state.connectedAddress,
        signingReady: displayConnected,
        signingStateSource: "ui-fallback",
        signingWalletName: state.connectedWallet,
      };
    }

    const moduleState = walletModule.getConnectedWalletState({
      walletName: state.connectedWallet,
      accountAddress: state.connectedAddress,
    });

    return {
      displayConnected,
      moduleState,
      signingAccountAddress: moduleState.accountAddress || state.connectedAddress,
      signingReady: displayConnected && moduleState.walletExists && moduleState.accountExists && moduleState.canSign,
      signingStateSource: "wallet-module",
      signingWalletName: moduleState.walletName || state.connectedWallet,
    };
  } catch (error) {
    debugMint("Active signing state lookup failed", errorDebugDetails(error));
    return {
      displayConnected,
      moduleState: fallback,
      signingAccountAddress: state.connectedAddress,
      signingReady: displayConnected,
      signingStateSource: "ui-fallback-after-error",
      signingWalletName: state.connectedWallet,
    };
  }
}

function mintReadiness() {
  if (state.isMinting) {
    return { ready: false, state: "pending", message: "NFTree mint transaction is pending in your wallet." };
  }

  if (!state.salePoolsLoaded) {
    return { ready: false, state: "loading", message: "Sale pool inventory is still loading. Try the buy button again in a moment." };
  }

  const pool = activeSalePool();
  const totalAvailable = Number(state.salePoolStatus.totalAvailable || 0);
  if (!pool) {
    return { ready: false, state: "sold-out", message: MINT_MESSAGES.noActivePool };
  }

  if (totalAvailable <= 0) {
    return { ready: false, state: "sold-out", message: "NFTree sale pools are sold out right now." };
  }

  return { ready: true, state: "ready", message: "Ready to buy." };
}

function updateMintButtons() {
  const readiness = mintReadiness();
  const signingState = getActiveSigningState();
  const balanceState = currentBalanceState();
  const priceLabel = formatMistAsSui(state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST);
  elements.mintTriggers.forEach((trigger) => {
    const balanceBlocksMint =
      signingState.displayConnected &&
      (balanceState.balanceStatus === "loading" || balanceState.blockedByInsufficientFunds);
    const disabled = !readiness.ready || balanceBlocksMint;
    trigger.classList.toggle("is-disabled", disabled);
    trigger.setAttribute("aria-disabled", disabled ? "true" : "false");
    trigger.dataset.mintState = readiness.state;
    trigger.dataset.balanceState = balanceState.balanceStatus || "idle";
    trigger.dataset.balanceBlocksMint = balanceBlocksMint ? "true" : "false";
    trigger.dataset.walletConnected = signingState.displayConnected ? "true" : "false";
    trigger.dataset.signingReady = signingState.signingReady ? "true" : "false";
    trigger.title = balanceBlocksMint
      ? (balanceState.balanceStatus === "loading" ? MINT_MESSAGES.checkingBalance : MINT_MESSAGES.insufficientSui)
      : (disabled ? readiness.message : "");

    if (state.isMinting) {
      trigger.textContent = "Buying...";
    } else if (signingState.displayConnected && balanceState.balanceStatus === "loading") {
      trigger.textContent = "Checking SUI balance";
    } else if (signingState.displayConnected && balanceState.blockedByInsufficientFunds) {
      trigger.textContent = "Insufficient SUI to buy";
    } else if (!readiness.ready && readiness.state === "loading") {
      trigger.textContent = "Checking sale pools";
    } else if (!readiness.ready) {
      trigger.textContent = readiness.message;
    } else if (signingState.displayConnected) {
      trigger.textContent = `Review mint · ${priceLabel}`;
    } else {
      trigger.textContent = "Connect wallet for sales pool";
    }
  });
}

function renderWalletState() {
  if(trackPoolSales)receiptControl(elements.mintContractStatus,state.connectedAddress,state.isMinting);
  window.dispatchEvent(new CustomEvent("nftree:account", {detail: {
    accountAddress: state.connectedAddress, walletName: state.connectedWallet,
  }}));
  setGroveWallet(state.connectedAddress || "");
  const isConnected = Boolean(state.connectedAddress && state.connectedWallet);
  const connectedText = isConnected
    ? `Connected: ${shortenAddress(state.connectedAddress)}`
    : "";
  const walletLabel = isConnected
    ? `${displayWalletName(state.connectedWallet)} - ${shortenAddress(state.connectedAddress)}`
    : "";

  if (isConnected) {
    elements.selectedWalletLabel.textContent = walletLabel;
    elements.walletConnectedSummary.textContent = connectedText;
    elements.walletConnectedSummary.hidden = false;
    elements.walletDisconnectButton.hidden = false;
    elements.walletDisconnectButton.disabled = state.isDisconnecting || state.isMinting;
    renderBalanceState();
    return;
  }

  elements.walletConnectedSummary.textContent = "";
  elements.walletConnectedSummary.hidden = true;
  elements.walletDisconnectButton.hidden = true;
  elements.walletDisconnectButton.disabled = true;
  renderBalanceState();

  if (!state.wallets.length) {
    elements.selectedWalletLabel.textContent = "No wallet detected";
  } else {
    elements.selectedWalletLabel.textContent = "Not connected";
  }
}

function updateWalletButton() {
  elements.walletConnectButton.hidden = false;

  if (state.connectedAddress) {
    elements.walletConnectButton.hidden = true;
    elements.walletConnectButton.disabled = true;
    elements.walletConnectButton.textContent = "Connect Wallet";
    return;
  }

  if (state.isConnecting) {
    elements.walletConnectButton.textContent = "Connecting...";
    elements.walletConnectButton.disabled = true;
    return;
  }

  if (state.isRestoringWallet) {
    elements.walletConnectButton.textContent = "Restoring wallet...";
    elements.walletConnectButton.disabled = true;
    return;
  }

  if (state.isDisconnecting) {
    elements.walletConnectButton.textContent = "Disconnecting...";
    elements.walletConnectButton.disabled = true;
    return;
  }

  if (state.isMinting) {
    elements.walletConnectButton.textContent = "Buying...";
    elements.walletConnectButton.disabled = true;
    return;
  }

  elements.walletConnectButton.textContent = "Connect Wallet";
  elements.walletConnectButton.disabled = false;
}

function savedWalletIsRegistered(stored) {
  const target = normalizedWalletName(stored?.walletName);
  return Boolean(target && state.wallets.some((wallet) => normalizedWalletName(wallet?.name) === target));
}

function applyRestoredWalletConnection(stored, restored, source) {
  const accountAddress = restored?.accountAddress || restored?.account || "";
  if (accountAddress !== stored.accountAddress) return false;

  state.connectedWallet = restored.walletName || stored.walletName;
  state.connectedAddress = accountAddress;
  state.selectedWallet = state.connectedWallet;
  subscribeToConnectedWallet();
  renderWalletState();
  refreshConnectedBalance();
  updateWalletButton();
  updateMintButtons();
  renderCompactWalletOptions();
  renderWalletModalOptions();
  setWalletStatus(`Restored ${state.connectedWallet}: ${shortenAddress(state.connectedAddress)}. Select Review mint to check your purchase.`, "ready");
  elements.mintContractStatus.textContent = `Restored: ${shortenAddress(state.connectedAddress)}. Ready to buy. No transaction has been submitted.`;
  debugMint("Restored connected wallet from saved hint", {
    walletName: state.connectedWallet,
    account: state.connectedAddress,
    source,
  });
  return true;
}

function restoreStoredWalletConnection() {
  if (state.connectedAddress) return Promise.resolve(true);
  if (walletRestorePromise) return walletRestorePromise;

  const stored = readStoredWalletConnection();
  const walletModule = window.NFTreeWalletMint;
  if (!stored || typeof walletModule?.getConnectedWalletState !== "function" ||
      typeof walletModule?.restoreWalletConnection !== "function") {
    return Promise.resolve(false);
  }

  const registeredNow = savedWalletIsRegistered(stored);
  const isLateAttempt = walletRestoreAttempted && walletRestoreAwaitingRegistration &&
    !walletRestoreLateAttempted && registeredNow;
  if (walletRestoreAttempted && !isLateAttempt) return Promise.resolve(false);

  walletRestoreAttempted = true;
  if (isLateAttempt) walletRestoreLateAttempted = true;
  state.isRestoringWallet = true;
  updateWalletButton();
  setWalletStatus(`Restoring ${stored.walletName} without opening a wallet prompt.`, "connecting");

  const activePromise = (async () => {
    try {
      const moduleState = walletModule.getConnectedWalletState({
        accountAddress: stored.accountAddress,
        walletName: stored.walletName,
      });
      if (moduleState.walletExists && moduleState.accountExists &&
          moduleState.accountAddress === stored.accountAddress && moduleState.canSign) {
        walletRestoreAwaitingRegistration = false;
        return applyRestoredWalletConnection(stored, {
          accountAddress: moduleState.accountAddress,
          walletName: moduleState.walletName || stored.walletName,
        }, "existing-wallet-state");
      }

      const restored = await walletModule.restoreWalletConnection(stored);
      if (restored?.connected && applyRestoredWalletConnection(stored, restored, "silent-connect")) {
        walletRestoreAwaitingRegistration = false;
        return true;
      }

      walletRestoreAwaitingRegistration = restored?.reason === "wallet-not-registered";
      if (restored?.definitive === true) clearStoredWalletConnection();
      setWalletStatus(
        restored?.definitive
          ? "The previously connected account is no longer available. Connect a wallet to continue."
          : "The saved wallet could not be restored silently. Connect a wallet to continue.",
        restored?.definitive ? "error" : "",
      );
      return false;
    } catch (error) {
      debugMint("Saved wallet restore failed", errorDebugDetails(error));
      setWalletStatus("The saved wallet could not be restored silently. Connect a wallet to continue.");
      return false;
    } finally {
      state.isRestoringWallet = false;
      renderWalletState();
      updateWalletButton();
      updateMintButtons();
      renderCompactWalletOptions();
      renderWalletModalOptions();
    }
  })();
  walletRestorePromise = activePromise;
  void activePromise.finally(() => {
    if (walletRestorePromise !== activePromise) return;
    walletRestorePromise = null;
    const stored = readStoredWalletConnection();
    if (walletRestoreAwaitingRegistration && !walletRestoreLateAttempted && savedWalletIsRegistered(stored)) {
      queueMicrotask(() => { void restoreStoredWalletConnection(); });
    }
  });
  return activePromise;
}

function setWallets(wallets) {
  state.wallets = Array.isArray(wallets) ? orderedWallets(wallets) : [];
  renderCompactWalletOptions();
  renderWalletModalOptions();
  void restoreStoredWalletConnection();

  if (!state.connectedAddress && !state.isRestoringWallet && !state.wallets.length) {
    setWalletStatus("No Sui wallet detected. Install or unlock a Sui wallet, then try again.", "error");
  } else if (!state.connectedAddress && !state.isRestoringWallet) {
    setWalletStatus("Choose a Sui wallet before buying.");
  }

  renderWalletState();
  updateWalletButton();
  updateMintButtons();
}

function refreshWallets() {
  try {
    const walletModule = getWalletModule();
    const wallets = typeof walletModule.availableWallets === "function"
      ? walletModule.availableWallets()
      : (walletModule.availableWalletNames?.() || []).map((name) => ({ name }));
    setWallets(wallets);
  } catch (error) {
    setWallets([]);
    setWalletStatus(walletErrorMessage(error, "Wallet detection is not ready yet."), "error");
  }
}

function renderCompactWalletOptions() {
  if (!elements.walletOptions) return;

  if (!state.wallets.length) {
    elements.walletOptions.innerHTML = `
      <button class="wallet-option wallet-option-empty" type="button" aria-pressed="false">
        <span class="wallet-icon wallet-icon-fallback" aria-hidden="true">?</span>
        <span>No wallet</span>
      </button>
    `;
    return;
  }

  elements.walletOptions.innerHTML = state.wallets
    .slice(0, 4)
    .map((wallet) => {
      const selected = wallet.name === state.selectedWallet || wallet.name === state.connectedWallet;
      const walletName = String(wallet.name || "Sui wallet");
      return `
        <button class="wallet-option ${selected ? "is-selected" : ""}" type="button" data-wallet="${escapeHtml(walletName)}" aria-pressed="${selected ? "true" : "false"}">
          ${walletIconMarkup(wallet)}
          <span>${escapeHtml(walletName.replace(/\s+wallet\b/i, ""))}</span>
        </button>
      `;
    })
    .join("");
  activateWalletIconFallbacks(elements.walletOptions);
}

function renderWalletModalOptions() {
  if (!elements.walletModalOptions) return;

  if (!state.wallets.length) {
    elements.walletModalOptions.innerHTML = `
      <div class="wallet-empty-state" role="status">
        <strong>No Sui wallet detected</strong>
        <p>Install or unlock a Sui-compatible wallet, then reopen this picker.</p>
      </div>
    `;
    setModalStatus("No Sui wallet detected in this browser.", "error");
    return;
  }

  elements.walletModalOptions.innerHTML = state.wallets
    .map((wallet) => {
      const walletName = String(wallet.name || "Sui wallet");
      return `
      <button class="wallet-modal-option ${walletName === state.selectedWallet ? "is-selected" : ""}" type="button" data-wallet="${escapeHtml(walletName)}">
        ${walletIconMarkup(wallet)}
        <span>${escapeHtml(walletName)}</span>
      </button>
    `;
    })
    .join("");
  activateWalletIconFallbacks(elements.walletModalOptions);
}

function openWalletPicker(walletName = "") {
  refreshWallets();
  if (walletName) state.selectedWallet = walletName;
  renderCompactWalletOptions();
  renderWalletModalOptions();

  if (state.wallets.length) {
    setModalStatus("Choose the Sui wallet to connect. Connecting does not purchase an NFTree.");
  }

  elements.walletPickerModal.hidden = false;
  elements.walletModalDialog?.focus();
}

function openWalletPickerForMint() {
  openWalletPicker();
  setWalletStatus(MINT_MESSAGES.connectBeforeMinting, "error");
  if (state.wallets.length) {
    setModalStatus(`${MINT_MESSAGES.connectBeforeMinting} Connecting does not purchase an NFTree.`);
  }
}

function closeWalletPicker() {
  elements.walletPickerModal.hidden = true;
}

function clearConnectedWalletState() {
  walletChangeUnsubscribe?.();
  walletChangeUnsubscribe = () => {};
  state.connectedWallet = "";
  state.connectedAddress = "";
  state.selectedWallet = "";
  clearBalanceState();
}

function subscribeToConnectedWallet() {
  walletChangeUnsubscribe?.();
  walletChangeUnsubscribe = () => {};

  const walletModule = window.NFTreeWalletMint;
  if (typeof walletModule?.onConnectedWalletChange !== "function" || !state.connectedWallet || !state.connectedAddress) {
    return;
  }

  walletChangeUnsubscribe = walletModule.onConnectedWalletChange(
    {
      walletName: state.connectedWallet,
      accountAddress: state.connectedAddress,
    },
    (event) => {
      if (!event?.connected) {
        clearConnectedWalletState();
        clearStoredWalletConnection();
        renderWalletState();
        updateWalletButton();
        updateMintButtons();
        renderCompactWalletOptions();
        renderWalletModalOptions();
        setWalletStatus(MINT_MESSAGES.walletDisconnected, "ready");
        elements.mintContractStatus.textContent = MINT_MESSAGES.walletDisconnected;
        return;
      }

      state.connectedWallet = event.walletName || state.connectedWallet;
      state.connectedAddress = event.account || state.connectedAddress;
      state.selectedWallet = state.connectedWallet;
      saveWalletConnection(state.connectedWallet, state.connectedAddress);
      renderWalletState();
      refreshConnectedBalance();
      updateWalletButton();
      updateMintButtons();
      renderCompactWalletOptions();
      renderWalletModalOptions();
      setWalletStatus(`Connected to ${state.connectedWallet}: ${shortenAddress(state.connectedAddress)}.`, "ready");
    },
  );
}

async function connectWallet(walletName) {
  state.selectedWallet = walletName;
  state.isConnecting = true;
  updateWalletButton();
  renderWalletState();
  renderCompactWalletOptions();
  renderWalletModalOptions();
  setWalletStatus(`Opening ${walletName} to connect.`, "connecting");
  setModalStatus(`Opening ${walletName}.`, "ready");
  debugMint("Connect wallet selected", {
    walletName,
    connectedWallet: state.connectedWallet,
    connectedAddress: state.connectedAddress,
  });

  try {
    const walletModule = getWalletModule();
    if (typeof walletModule.connectWallet !== "function") {
      throw new Error("The NFTree wallet module does not expose a connect function yet. Refresh the page and try again.");
    }

    const result = await walletModule.connectWallet({ walletName });
    state.connectedWallet = result.walletName;
    state.connectedAddress = result.account;
    state.selectedWallet = result.walletName;
    saveWalletConnection(result.walletName, result.account);
    subscribeToConnectedWallet();
    renderWalletState();
    refreshConnectedBalance();
    setWalletStatus(`Connected to ${result.walletName}: ${shortenAddress(result.account)}. Select Review mint to check your purchase.`, "ready");
    setModalStatus(`Connected to ${shortenAddress(result.account)}. Close this picker and select Review mint when ready.`, "ready");
    elements.mintContractStatus.textContent = `Connected: ${shortenAddress(result.account)}. Ready to buy. No transaction has been submitted.`;
    closeWalletPicker();
    debugMint("Wallet connected", {
      walletName: result.walletName,
      account: result.account,
      connectOnly: true,
    });
  } catch (error) {
    const message = walletErrorMessage(error, "Wallet connection was not completed.");
    debugMint("Wallet connection failed", errorDebugDetails(error));
    setWalletStatus(message, "error");
    setModalStatus(message, "error");
    elements.mintContractStatus.textContent = "No mint transaction was completed.";
  } finally {
    state.isConnecting = false;
    renderWalletState();
    updateWalletButton();
    updateMintButtons();
    renderCompactWalletOptions();
    renderWalletModalOptions();
  }
}

async function disconnectWallet() {
  const walletName = state.connectedWallet;
  const accountAddress = state.connectedAddress;
  debugMint("Disconnect wallet clicked", { walletName, accountAddress });

  state.isDisconnecting = true;
  renderWalletState();
  updateWalletButton();
  updateMintButtons();

  try {
    const walletModule = window.NFTreeWalletMint;
    if (typeof walletModule?.disconnectWallet === "function" && (walletName || accountAddress)) {
      await walletModule.disconnectWallet({ walletName, accountAddress });
    }
  } catch (error) {
    debugMint("Wallet disconnect failed; clearing local state", errorDebugDetails(error));
    console.warn("NFTree wallet disconnect failed; clearing local wallet state.", error);
  } finally {
    clearConnectedWalletState();
    clearStoredWalletConnection();
    state.isDisconnecting = false;
    closeWalletPicker();
    renderWalletState();
    updateWalletButton();
    updateMintButtons();
    renderCompactWalletOptions();
    renderWalletModalOptions();
    setWalletStatus(MINT_MESSAGES.walletDisconnected, "ready");
    elements.mintContractStatus.textContent = MINT_MESSAGES.walletDisconnected;
  }
}

async function mintConnectedWallet() {
  const signingState = getActiveSigningState();
  const pool = activeSalePool();
  debugMint("Mint flow started", {
    activePoolId: pool?.poolId || "",
    connectedWallet: state.connectedWallet,
    connectedAddress: state.connectedAddress,
    displayConnected: signingState.displayConnected,
    moduleState: signingState.moduleState,
    salePoolsLoaded: state.salePoolsLoaded,
    selectedAccountAddress: signingState.signingAccountAddress,
    selectedWalletName: signingState.signingWalletName,
    signingReady: signingState.signingReady,
    signingStateSource: signingState.signingStateSource,
    balance: balanceDebugState(),
  });
  const readiness = mintReadiness();
  if (!readiness.ready) {
    debugMint("Mint branch: blocked -> readiness", {
      reason: readiness.message,
      readiness,
      salePoolsLoaded: state.salePoolsLoaded,
      activePoolId: pool?.poolId || "",
    });
    setWalletStatus(readiness.message, readiness.state === "pending" ? "connecting" : "error");
    elements.mintContractStatus.textContent = readiness.message;
    return;
  }

  if (!signingState.displayConnected) {
    debugMint("Mint branch: disconnected -> open picker", {
      connectedWallet: state.connectedWallet,
      connectedAddress: state.connectedAddress,
      moduleState: signingState.moduleState,
    });
    openWalletPickerForMint();
    return;
  }

  const balanceState = currentBalanceState();
  if (balanceState.balanceStatus === "loading") {
    debugMint("Mint branch: blocked -> balance loading", {
      ...balanceState,
      activePoolId: pool?.poolId || "",
    });
    setWalletStatus(MINT_MESSAGES.checkingBalance, "connecting");
    elements.mintContractStatus.textContent = MINT_MESSAGES.checkingBalance;
    updateMintButtons();
    return;
  }

  if (balanceState.blockedByInsufficientFunds) {
    debugMint("Mint branch: blocked -> insufficient balance", {
      ...balanceState,
      activePoolId: pool?.poolId || "",
    });
    setWalletStatus(MINT_MESSAGES.insufficientSui, "error");
    elements.mintContractStatus.textContent =
      `SUI balance: ${balanceState.balanceSui || "0 SUI"}. ${MINT_MESSAGES.insufficientSui}`;
    updateMintButtons();
    return;
  }

  if (!signingState.signingReady) {
    debugMint("Mint branch: connected -> preview with signing-state warning", {
      connectedWallet: state.connectedWallet,
      connectedAddress: state.connectedAddress,
      moduleState: signingState.moduleState,
      balance: balanceState,
    });
  } else {
    debugMint("Mint branch: connected -> preview", {
      connectedWallet: state.connectedWallet,
      connectedAddress: state.connectedAddress,
      moduleState: signingState.moduleState,
      balance: balanceState,
    });
  }

  const priceLabel = formatMistAsSui(state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST);
  const buyer=signingState.signingAccountAddress;
  const walletName=signingState.signingWalletName;
  const current=()=>{
    const now=getActiveSigningState();
    return now.displayConnected && now.signingAccountAddress===buyer && now.signingWalletName===walletName &&
      state.connectedAddress===buyer && activeSalePool()?.poolId===pool.poolId &&
      formatMistAsSui(state.salePoolStatus?.mintPriceMist || MINT_PRICE_MIST)===priceLabel;
  };
  if(state.isMinting||!current())return;
  let pilot=false;
  try{pilot=trackPoolSales&&await pilotBuyer(buyer)}catch{
    elements.mintContractStatus.textContent='Pilot unavailable. No purchase was started.';return;
  }
  if(!current()||state.isMinting)return;
  if(pilot){
    try{pendingSale(buyer)}catch{
      elements.mintContractStatus.textContent='Browser storage is required to recover purchase receipts. No purchase was started.';
      return;
    }
  }
  const proceed=await reviewMint({wallet:buyer,price:priceLabel,current,pilot,
    sign:message=>getWalletModule().signReferralClaim({walletName,accountAddress:buyer,message})});
  if(!proceed||!current()||state.isMinting)return;
  const previewMessage = mintPreviewMessage(priceLabel);
  state.isMinting = true;
  renderWalletState();
  updateWalletButton();
  updateMintButtons();
  setWalletStatus(previewMessage, "connecting");
  elements.mintContractStatus.textContent = previewMessage;
  debugMint("Mint preview shown", {
    message: previewMessage,
    walletName: signingState.signingWalletName || state.connectedWallet,
    accountAddress: signingState.signingAccountAddress || state.connectedAddress,
    walletChains: "See NFTree wallet bundle debug log for detected chains.",
    walletFeatures: "See NFTree wallet bundle debug log for detected features.",
    activePoolId: pool?.poolId || "",
    activePoolLabel: pool?.label || "",
    mintConfigId: state.salePoolStatus.mintConfigId || MINT_CONFIG_ID,
    mintPriceMist: state.salePoolStatus.mintPriceMist || MINT_PRICE_MIST,
    transactionTarget: `${state.salePoolStatus.latestPackageId || LATEST_PACKAGE_ID}::collection::purchase`,
    balance: balanceState,
  });
  await nextFrame();
  await wait(450);

  try {
    const walletModule = getWalletModule();
    if (typeof walletModule.mintWithConnectedWallet !== "function") {
      throw new Error("The NFTree wallet module cannot mint with the connected wallet yet. Refresh the page and try again.");
    }

    const walletAddress = signingState.signingAccountAddress || state.connectedAddress;
    if (trackPoolSales!==walletModule.trackPoolSales || (pilot && (proceed.buyer!==buyer || !proceed.recipient)))throw Error('Refresh NFTree.net before purchasing.');
    const referralPreflight = pilot ? {} : await prepareReferralClaim({
      referralCode: state.referralCode,
      walletAddress,
      requestChallenge: referralRequest,
      signClaim: (message) => walletModule.signReferralClaim({
        walletName: signingState.signingWalletName || state.connectedWallet,
        accountAddress: walletAddress,
        message,
      }),
    });
    if (referralPreflight.error) {
      const notice = `Referral verification is unavailable (${referralPreflight.error.message}). Continuing with an unattributed mint.`;
      setWalletStatus(notice, "connecting");
      elements.mintContractStatus.textContent = notice;
    }

    if (!current()) throw Error('Wallet or pool changed. Review the purchase again.');
    const result = await walletModule.mintWithConnectedWallet({
      review:pilot ? {...proceed,current,pool:pool.poolId} : null,
      walletName: signingState.signingWalletName || state.connectedWallet,
      accountAddress: signingState.signingAccountAddress || state.connectedAddress,
      salePoolStatus: state.salePoolStatus,
    });

    const digest = String(result.digest || "");
    const explorerUrl = suiExplorerTxUrl(digest);
    let referralMessage = "";
    if (result.tracked) {
      referralMessage=proceed.recipient?' Referral of 1 SUI pending treasury review. Payouts are disabled.':' Direct purchase recorded.';
    } else if (referralPreflight.claim) {
      try {
        const claim = {
          digest,
          poolId: result.poolId || pool?.poolId || "",
          ...referralPreflight.claim,
        };
        await recordReferralWithRetry(claim);
        clearPreparedReferralClaim(state.referralCode, walletAddress);
        savePendingReferralClaims(pendingReferralClaims().filter((item) => item.digest !== digest));
        referralMessage = ` Referral recorded for ${escapeHtml(state.referralName)}.`;
      } catch (attributionError) {
        const claim = { digest, poolId: result.poolId || pool?.poolId || "", ...referralPreflight.claim };
        const pending = pendingReferralClaims().filter((item) => item.digest !== digest);
        const retryClaim = shouldRetryReferral(attributionError) ? nextPendingClaim(claim) : null;
        if (retryClaim) pending.push(retryClaim);
        savePendingReferralClaims(pending);
        if (!retryClaim) clearPreparedReferralClaim(state.referralCode, walletAddress);
        referralMessage = retryClaim
          ? ` The NFT mint succeeded, but referral attribution is pending and will be retried: ${escapeHtml(attributionError.message)}.`
          : ` The NFT mint succeeded, but referral attribution was rejected and will not be retried: ${escapeHtml(attributionError.message)}.`;
      }
    } else if (state.referralCode) {
      referralMessage = " This mint was completed without referral attribution because referral verification was unavailable or unsupported.";
    }
    const successMessage =
      `Mint succeeded. Transaction digest: ${escapeHtml(digest)}. ` +
      `<a href="${escapeHtml(explorerUrl)}" target="_blank" rel="noreferrer">View on Sui Explorer</a>` +
      referralMessage;
    await loadSalePools();
    refreshConnectedBalance();
    setWalletStatus(`Mint succeeded through ${result.walletName}.`, "ready");
    elements.mintContractStatus.innerHTML = successMessage;
    window.dispatchEvent(new CustomEvent('nftree:mint-complete', { detail: { buyer } }));
    debugMint("Mint transaction succeeded", {
      digest,
      explorerUrl,
      walletName: result.walletName,
      poolId: result.poolId || "",
      referralCode: state.referralCode,
      referralName: state.referralName,
    });
  } catch (error) {
    const message = mintErrorMessage(error, "Wallet mint was not completed.");
    debugMint("Mint transaction failed", errorDebugDetails(error));
    setWalletStatus(message, "error");
    elements.mintContractStatus.textContent = error?.digest
      ? `Transaction ${shortId(error.digest)} was submitted but did not mint an NFTree. ${message}`
      : message;
  } finally {
    state.isMinting = false;
    renderWalletState();
    updateWalletButton();
    updateMintButtons();
  }
}

elements.walletOptions?.addEventListener("click", (event) => {
  const button = event.target.closest(".wallet-option");
  if (!button) return;
  openWalletPicker(button.dataset.wallet || "");
});

elements.mintTriggers.forEach((trigger) => {
  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    const signingState = getActiveSigningState();
    const readiness = mintReadiness();
    const pool = activeSalePool();
    const balanceState = currentBalanceState();
    debugMint("Mint button clicked", {
      activePoolId: pool?.poolId || "",
      id: trigger.id || "",
      label: trigger.textContent.trim().replace(/\s+/g, " "),
      href: trigger.getAttribute("href") || "",
      mintState: trigger.dataset.mintState || "",
      salePoolLoaded: state.salePoolsLoaded,
      selectedAccountAddress: signingState.signingAccountAddress,
      selectedWalletName: signingState.signingWalletName,
      signingModuleState: signingState.moduleState,
      signingReady: signingState.signingReady,
      uiDisplayConnected: signingState.displayConnected,
      connectedWallet: state.connectedWallet,
      connectedAddress: state.connectedAddress,
      balance: balanceState,
      expectedBranch: !readiness.ready
        ? `blocked -> ${readiness.message}`
        : signingState.displayConnected && balanceState.balanceStatus === "loading"
          ? "blocked -> balance loading"
          : signingState.displayConnected && balanceState.blockedByInsufficientFunds
            ? "blocked -> insufficient balance"
        : signingState.displayConnected
          ? "connected -> preview"
          : "disconnected -> open picker",
    });
    mintConnectedWallet();
  });
});

elements.mintRouteLinks.forEach((link) => {
  link.addEventListener("click", (event) => {
    const destination = new URL(link.href, window.location.href);
    if (!isMintRoute() || !isMintRoute(destination.pathname)) return;

    event.preventDefault();
    focusMintSection({ updateHash: true });
  });
});

elements.walletPickerModal.addEventListener("click", (event) => {
  if (event.target.closest("[data-wallet-picker-close]")) {
    closeWalletPicker();
    return;
  }

  const walletButton = event.target.closest(".wallet-modal-option");
  if (walletButton?.dataset.wallet) {
    connectWallet(walletButton.dataset.wallet);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.walletPickerModal.hidden) {
    closeWalletPicker();
  }
});

elements.walletConnectButton.addEventListener("click", () => {
  openWalletPicker();
});

elements.walletDisconnectButton.addEventListener("click", disconnectWallet);
elements.backToTopButton?.addEventListener("click", scrollToTop);
window.addEventListener("scroll", updateBackToTopButton, { passive: true });
window.addEventListener("resize", updateBackToTopButton);

captureReferralSource();
retryPendingReferralClaims();
refreshWallets();
window.NFTreeWalletMint?.onWalletsChanged?.(setWallets);
renderWalletState();
updateMintButtons();
updateBackToTopButton();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", focusMintRouteIfNeeded, { once: true });
} else {
  focusMintRouteIfNeeded();
}

loadSalePools();
loadOfficial();
let inView = false;
function refreshVisible() {
  if (sourceSelected()==='external' && !elements.refreshListings.disabled) loadListings();
}
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry])=>{
    inView = entry.isIntersecting;
    if (inView && !state.listings.length) refreshVisible();
  },{rootMargin:'300px'}).observe(document.getElementById('marketResults'));
} else {
  inView = true;
  refreshVisible();
}
watchTradePort(()=>inView,refreshVisible);

// Collector saves only sign an explicit profile message with the active account.
window.NFTreeSignCollectorProfile = async (owner, message) => {
  if (state.connectedAddress !== owner || !state.connectedWallet) throw new Error("Connect the profile owner's wallet first.");
  const result = await window.NFTreeWalletMint.signCollectorProfile({walletName:state.connectedWallet,accountAddress:owner,message});
  if (state.connectedAddress !== owner) throw new Error("Wallet changed. Reconnect before publishing.");
  return result;
};

window.NFTreeSetSuinsAvatar = async (owner,name,avatar) => {
  if(state.connectedAddress!==owner||!state.connectedWallet)throw new Error("Connect the name owner's wallet first.");
  return window.NFTreeWalletMint.setSuinsAvatar({walletName:state.connectedWallet,accountAddress:owner,name,avatar});
};

window.NFTreeReviewTransfer = async (owner,id,recipient) => {
 if(state.connectedAddress!==owner||!state.connectedWallet)throw Error('Connect the NFTree owner’s wallet first.');
 return window.NFTreeWalletMint.reviewNFTreeTransfer({walletName:state.connectedWallet,accountAddress:owner,id,recipient});
};
window.NFTreeSendTransfer = async (owner,review) => {
 if(state.connectedAddress!==owner||!state.connectedWallet)throw Error('Wallet changed. Review the transfer again.');
 return window.NFTreeWalletMint.sendNFTreeTransfer({walletName:state.connectedWallet,accountAddress:owner,review});
};
