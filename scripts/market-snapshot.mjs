// Reproducible Stellar mainnet market snapshot. Public Horizon only, no keys,
// no signing, nothing submitted. Writes docs/market-snapshot.json.
//
// Fixed asset list (code plus issuer is the identity on Stellar; the code
// alone is not):
//
// 1. USDC, issuer GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
//    Source: Circle developer docs, USDC contract addresses page, which lists
//    the Stellar mainnet entry as USDC-<issuer above>:
//    https://developers.circle.com/stablecoins/usdc-contract-addresses
//    Cross-check: Circle stellar.toml linked from the Horizon asset record.
//
// 2. BENJI, issuer GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5
//    Source: Franklin Templeton Benji contracts page, which lists
//    "BENJI (Stellar) Fund Token" at the issuer account above:
//    https://digitalassets.franklintempleton.com/benji/benji-contracts/
//    Cross-check: Franklin Templeton stellar.toml, [[CURRENCIES]] code BENJI
//    with the same issuer, "1 BENJI token corresponds to 1 share of the fund":
//    https://www.franklintempleton.com/.well-known/stellar.toml
//
// Spiko SAFO is deliberately not in this list: on Stellar it is a Soroban
// token contract, not a classic asset with an issuer account, so Horizon
// /assets cannot report its trustlines or supply the same way. BENJI is the
// tokenized fund asset measured here instead of inventing a SAFO figure.
//
// Methodology:
// - GET /ledgers?order=desc&limit=1 for the head ledger before and after.
// - GET /assets?asset_code=..&asset_issuer=.. per asset. Supply outside the
//   issuer account is the sum of every balance bucket Horizon returns
//   (authorized, authorized_to_maintain_liabilities, unauthorized) plus
//   claimable_balances_amount, liquidity_pools_amount and contracts_amount.
//   All arithmetic is exact integer stroops (7 decimals), never floats.
// - Trustlines are accounts.authorized plus
//   accounts.authorized_to_maintain_liabilities plus accounts.unauthorized.
//   Horizon does not return a count of accounts with a balance above zero in
//   this response, so no field here is called "holders".
// - Payments sample: the 5,000 most recent records from GET /payments
//   (25 pages of 200, cursor pagination, order=desc). A record counts for an
//   asset when transaction_successful is true, the type is payment,
//   path_payment_strict_receive or path_payment_strict_send, and
//   asset_code plus asset_issuer match. For path payments asset_code is the
//   destination asset and amount is the amount delivered, so this measures
//   value received in that asset. Ledger range is decoded from each
//   record paging_token (TOID: ledger sequence is the high 32 bits) and
//   cross-checked against created_at ordering in the output fields.
//
// Limitations (also recorded in the JSON):
// - The payments sample is a short recent window, not a daily volume. Do not
//   annualise it. It excludes Soroban invoke_host_function transfers through
//   the Stellar Asset Contract, DEX trades and offers, liquidity pool
//   deposits and withdrawals, claimable balance creation and claiming, and
//   path payments where the asset is only the source asset.
// - Trustlines are not holders with a balance. An authorized trustline can
//   hold zero. Contract balances are aggregated in contracts_amount with
//   num_contracts, not broken out per holder.
// - Asset records are read at slightly different moments inside the ledger
//   range recorded; supply and trustlines move every ledger.
// - Gross payment volume counts every hop. The same USDC moving between
//   exchange, market maker and user accounts counts each time. It is not
//   unique users, not treasury flow, and not demand for Scrub.
//
// Usage: node scripts/market-snapshot.mjs
// Optional: SCRUB_MARKET_HORIZON_URL=https://horizon.stellar.org (default)

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HORIZON = (process.env.SCRUB_MARKET_HORIZON_URL || "https://horizon.stellar.org").replace(/\/$/, "");
const SAMPLE_TARGET = 5000;
const PAGE_LIMIT = 200;

const ASSETS = [
  {
    code: "USDC",
    issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    label: "Circle USDC on Stellar mainnet",
    identitySource:
      "https://developers.circle.com/stablecoins/usdc-contract-addresses",
  },
  {
    code: "BENJI",
    issuer: "GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5",
    label: "Franklin Templeton BENJI (Franklin OnChain U.S. Government Money Fund share token) on Stellar mainnet",
    identitySource:
      "https://digitalassets.franklintempleton.com/benji/benji-contracts/",
    identityCrossCheck:
      "https://www.franklintempleton.com/.well-known/stellar.toml",
  },
];

// Exact decimal string (7 places) to integer stroops.
function toStroops(s) {
  const neg = s.startsWith("-");
  const [whole, frac = ""] = (neg ? s.slice(1) : s).split(".");
  const v = BigInt(whole) * 10_000_000n + BigInt((frac + "0000000").slice(0, 7));
  return neg ? -v : v;
}
function fromStroops(v) {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const whole = a / 10_000_000n;
  const frac = (a % 10_000_000n).toString().padStart(7, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "scrub-market-snapshot" },
  });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res.json();
}

async function headLedger() {
  const d = await getJson(`${HORIZON}/ledgers?order=desc&limit=1`);
  const r = d._embedded.records[0];
  return { sequence: r.sequence, closedAt: r.closed_at, hash: r.hash, protocolVersion: r.protocol_version };
}

async function assetSnapshot(asset) {
  const url = `${HORIZON}/assets?asset_code=${asset.code}&asset_issuer=${asset.issuer}`;
  const d = await getJson(url);
  const records = d._embedded.records;
  if (records.length !== 1) {
    throw new Error(`expected exactly 1 Horizon asset record for ${asset.code}/${asset.issuer}, got ${records.length}`);
  }
  const r = records[0];
  const components = {
    balancesAuthorized: r.balances.authorized,
    balancesAuthorizedToMaintainLiabilities: r.balances.authorized_to_maintain_liabilities,
    balancesUnauthorized: r.balances.unauthorized,
    claimableBalancesAmount: r.claimable_balances_amount,
    liquidityPoolsAmount: r.liquidity_pools_amount,
    contractsAmount: r.contracts_amount,
  };
  const supplyStroops = Object.values(components).reduce((acc, s) => acc + toStroops(s), 0n);
  const trustlines = {
    authorized: r.accounts.authorized,
    authorizedToMaintainLiabilities: r.accounts.authorized_to_maintain_liabilities,
    unauthorized: r.accounts.unauthorized,
  };
  trustlines.total = trustlines.authorized + trustlines.authorizedToMaintainLiabilities + trustlines.unauthorized;
  return {
    code: asset.code,
    issuer: asset.issuer,
    label: asset.label,
    identitySource: asset.identitySource,
    ...(asset.identityCrossCheck ? { identityCrossCheck: asset.identityCrossCheck } : {}),
    horizonUrl: url,
    stellarToml: r._links?.toml?.href ?? null,
    assetType: r.asset_type,
    stellarAssetContractId: r.contract_id ?? null,
    flags: r.flags,
    trustlines,
    holdersWithBalance: null,
    holdersNote:
      "Horizon /assets does not return a count of accounts with balance above zero in this response. Trustlines above are not holders with a balance.",
    numClaimableBalances: r.num_claimable_balances,
    numLiquidityPools: r.num_liquidity_pools,
    numContracts: r.num_contracts,
    supplyComponents: components,
    supplyOutsideIssuer: fromStroops(supplyStroops),
    supplyDefinition:
      "Sum of balances.authorized, balances.authorized_to_maintain_liabilities, balances.unauthorized, claimable_balances_amount, liquidity_pools_amount and contracts_amount, in exact stroops.",
  };
}

const PAYMENT_TYPES = new Set(["payment", "path_payment_strict_receive", "path_payment_strict_send"]);

async function paymentsSample() {
  let url = `${HORIZON}/payments?order=desc&limit=${PAGE_LIMIT}`;
  const records = [];
  let pages = 0;
  while (records.length < SAMPLE_TARGET) {
    const d = await getJson(url);
    const page = d._embedded.records;
    if (page.length === 0) break;
    records.push(...page);
    pages += 1;
    url = d._links.next.href;
  }
  const sample = records.slice(0, SAMPLE_TARGET);
  const ledgerOf = (r) => Number(BigInt(r.paging_token) >> 32n);
  const perAsset = {};
  for (const asset of ASSETS) {
    const hits = sample.filter(
      (r) =>
        r.transaction_successful === true &&
        PAYMENT_TYPES.has(r.type) &&
        r.asset_code === asset.code &&
        r.asset_issuer === asset.issuer,
    );
    const amounts = hits.map((r) => toStroops(r.amount));
    const gross = amounts.reduce((a, b) => a + b, 0n);
    const sorted = [...amounts].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = sorted.length
      ? sorted.length % 2
        ? sorted[(sorted.length - 1) / 2]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2n
      : 0n;
    perAsset[asset.code] = {
      paymentCount: hits.length,
      shareOfSampleRecords: sample.length ? Number((hits.length / sample.length).toFixed(6)) : 0,
      grossVolumeReceived: fromStroops(gross),
      meanPayment: hits.length ? fromStroops(gross / BigInt(hits.length)) : "0.0000000",
      medianPayment: fromStroops(median),
      maxPayment: sorted.length ? fromStroops(sorted[sorted.length - 1]) : "0.0000000",
      distinctSenders: new Set(hits.map((r) => r.from)).size,
      distinctRecipients: new Set(hits.map((r) => r.to)).size,
      byType: Object.fromEntries(
        [...PAYMENT_TYPES].map((t) => [t, hits.filter((r) => r.type === t).length]),
      ),
    };
  }
  const first = sample[0];
  const last = sample[sample.length - 1];
  return {
    definition:
      "Most recent payment records from Horizon /payments, order=desc, cursor paginated. Counts only successful payment, path_payment_strict_receive and path_payment_strict_send records whose asset_code and asset_issuer match (destination asset and delivered amount for path payments).",
    sampleTargetRecords: SAMPLE_TARGET,
    sampleRecords: sample.length,
    pagesFetched: pages,
    pageLimit: PAGE_LIMIT,
    newestRecord: { createdAt: first.created_at, ledger: ledgerOf(first), pagingToken: first.paging_token },
    oldestRecord: { createdAt: last.created_at, ledger: ledgerOf(last), pagingToken: last.paging_token },
    ledgerRange: { from: ledgerOf(last), to: ledgerOf(first), ledgersSpanned: ledgerOf(first) - ledgerOf(last) + 1 },
    windowSeconds: Math.round((Date.parse(first.created_at) - Date.parse(last.created_at)) / 1000),
    perAsset,
  };
}

const startedAt = new Date().toISOString();
const headBefore = await headLedger();
const assets = [];
for (const asset of ASSETS) assets.push(await assetSnapshot(asset));
const payments = await paymentsSample();
const headAfter = await headLedger();

const snapshot = {
  schema: "scrub-market-snapshot/1",
  network: "Stellar mainnet (Public Global Stellar Network ; September 2015)",
  generatedAt: new Date().toISOString(),
  startedAt,
  horizonBaseUrl: HORIZON,
  endpoints: [
    `${HORIZON}/ledgers?order=desc&limit=1`,
    ...ASSETS.map((a) => `${HORIZON}/assets?asset_code=${a.code}&asset_issuer=${a.issuer}`),
    `${HORIZON}/payments?order=desc&limit=${PAGE_LIMIT} (then cursor pagination via _links.next)`,
  ],
  headLedgerBefore: headBefore,
  headLedgerAfter: headAfter,
  assets,
  paymentsSample: payments,
  methodology: [
    "Fixed asset list in scripts/market-snapshot.mjs with identity sources in code comments. Code plus issuer is the asset identity.",
    "Supply outside issuer is the exact stroop sum of every Horizon balance bucket plus claimable, liquidity pool and contract amounts.",
    "Trustlines are the sum of Horizon accounts.authorized, accounts.authorized_to_maintain_liabilities and accounts.unauthorized.",
    "Payments sample is the 5000 most recent Horizon /payments records. See paymentsSample.definition.",
    "No keys, no signing, nothing submitted. Public Horizon reads only.",
  ],
  limitations: [
    "Trustlines are not holders with a balance. Horizon /assets does not return a balance-above-zero account count in this response, so holdersWithBalance is null rather than estimated.",
    "The payments sample covers a short recent window (see windowSeconds and ledgerRange). It is not a daily volume and must not be annualised.",
    "The payments sample excludes Soroban invoke_host_function transfers through the Stellar Asset Contract, DEX trades and offers, liquidity pool deposits and withdrawals, claimable balance operations, and path payments where the asset is only the source asset. True USDC movement is higher than the sampled classic payment volume.",
    "Gross volume counts every hop, including exchange and market maker shuffling. It is not unique users, treasury flow, or demand for Scrub.",
    "Asset records and the payments sample are read sequentially inside the recorded head ledger range, not atomically at one ledger. Supply and trustlines move every ledger.",
    "BENJI is one tokenized fund share token on Stellar, measured as a market example. It is not total Stellar RWA value and says nothing about that issuer wanting or needing Scrub.",
    "Spiko SAFO is omitted because it is a Soroban token contract on Stellar, not a classic asset Horizon /assets can report the same way. No SAFO figure is estimated here.",
  ],
  reproduce: "node scripts/market-snapshot.mjs",
};

const outPath = join(dirname(fileURLToPath(import.meta.url)), "..", "docs", "market-snapshot.json");
writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + "\n");

for (const a of assets) {
  console.log(
    `${a.code} issuer ${a.issuer}: supplyOutsideIssuer=${a.supplyOutsideIssuer} trustlines total=${a.trustlines.total} authorized=${a.trustlines.authorized} contracts=${a.numContracts} contractsAmount=${a.supplyComponents.contractsAmount}`,
  );
}
console.log(
  `payments sample: ${payments.sampleRecords} records, ledgers ${payments.ledgerRange.from} to ${payments.ledgerRange.to}, window ${payments.windowSeconds}s, USDC payments=${payments.perAsset.USDC.paymentCount} gross=${payments.perAsset.USDC.grossVolumeReceived}, BENJI payments=${payments.perAsset.BENJI.paymentCount} gross=${payments.perAsset.BENJI.grossVolumeReceived}`,
);
console.log(`head ledger ${headBefore.sequence} -> ${headAfter.sequence}, wrote ${outPath}`);
