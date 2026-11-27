// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Radar-3 is FITTED, not hand-picked. Its constants come from an ordinary-least-squares regression
// on the snapshot's own live-token peers — the 128 protocols that carry both a market cap and a TVL
// (one record, autofinance, carries a non-positive market cap and is excluded). The regression fits
// ln(market cap / TVL) on category-group intercepts and ln(TVL / $100M):
//
//   y = a_group + b x ln(tvl_usd / 1e8),   R^2 = 0.18, residual sd 2.09 in log space.
//
//   a_high = -2.088 (fee-earning vaults and managed capital: base multiple 0.124)
//   a_mid  = -1.641 (most categories: base multiple 0.194)
//   a_low  = -1.761 (stablecoin, bridge, chain, payments infra: base multiple 0.172)
//   b      = -0.507 (a protocol ten times larger carries a multiple ~0.31x as large:
//                    market cap grows sub-linearly with TVL, so implied value grows as TVL^0.49)
//
// Held out, the fitted model is checked two ways, and both numbers are stated in the dashboard:
// leave-one-out (refit without each peer, predict it) gives a median error multiple of 3.36x with
// 29.7% of peers predicted within 2x; walk-forward (fit the 47 peers listed before 18 Feb 2024,
// test the 48 listed after) gives 4.29x median and 31.3% within 2x. The ratio is a noisy thing to
// predict — a one-standard-deviation miss is x8.1 — and the panel says so plainly.
//
// Ablation decided what radar-3 keeps. The full regression also tried seven-day growth, age with
// no token, and chain count; dropping the size term worsens leave-one-out error from 3.85x to
// 5.76x, so it stays, while dropping growth, age or chains leaves it at 3.83x / 3.81x / 3.71x —
// the peer record gives those three no predictive value, so radar-3 sets them to neutral
// (growth weight 0, maturity 1.00, chain step 0) instead of keeping hand-picked numbers that the
// data does not support. The youth cut (x0.85 under 90 days) is kept as a stated prior, not a
// fitted term: a protocol younger than one quarter has no track record yet.
//
// Implied value follows only from the snapshot's own figures — TVL, its category group, and the
// fitted size elasticity. No protocol name is ever special-cased: the same function scores every
// row, and every multiplier below is stated in the dashboard so a reader can recompute any row
// by hand:
//
//   base         = tvl_usd x BASE_MULTIPLE                       (0.194: the fitted mid-group
//                                                                intercept, exp(-1.641))
//   sizeMult     = (tvl_usd / 1e8) ^ SIZE_ELASTICITY            (-0.507: larger protocols carry
//                                                                a smaller multiple of TVL)
//   growthMult   = 1.00                                         (fitted weight 0: the peer record
//                                                                gives seven-day growth no value)
//   maturityMult = 1.00                                         (fitted slope <= 0: among live peers
//                                                                age measures time-since-listing,
//                                                                not time-to-launch, so it is dropped)
//   chainMult    = 1.00                                         (fitted step 0: chain count adds
//                                                                nothing once size is controlled)
//   categoryMult = 0.640 / 1.00 / 0.887 by category group        (exp(a_group - a_mid): the fitted
//                                                                group intercepts, relative to mid)
//   youth        = 0.85 if age_days < 90, else 1.0              (stated prior, not fitted)
//   implied      = max(1, round(base x sizeMult x growthMult x maturityMult x chainMult
//                          x categoryMult x youth))
//
// The multipliers are not inlined in one expression: each is a named, exported function —
// growthFactor, maturityFactor, chainFactor, categoryFactor, youthFactor and sizeFactor — so a
// reader (and the dashboard's recompute check) can call any one of them on its own and see
// exactly what it contributes. impliedValue is only the assembly: base times the factors,
// rounded, floored at 1. The constants are stated in the dashboard and changeable in the model
// sandbox. No protocol name is ever special-cased: the same function scores every row.
//
// Launch odds are a second, separate number: the share of comparable protocols that already
// trade. Protocols are bucketed by age (<180d / 180-540d / 540-1095d / >1095d / unknown) and TVL
// (<$100M / $100M-$500M / >$500M); within a bucket, odds = (live + 1) / (live + pre + 2), with
// Laplace smoothing so a small bucket never claims 0% or 100%. A protocol is "live" when it
// carries a positive market cap. The odds describe the peers' record — they are NOT a prediction
// of whether or when a protocol issues a token, and the dashboard says so in those words.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them.
 *  Fitted values come from the regression on the snapshot's 128 live-token peers (see the file
 *  header); the three terms the peer record rejected carry their neutral value — growth_weight 0,
 *  maturity_range 0, chain_step 0 — so the factors they feed are 1.00 and the code that reads
 *  them needs no special case. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
  youth_days: number;
  youth_mult: number;
  category_high: number;
  category_mid: number;
  category_low: number;
  size_elasticity: number;
  size_reference_usd: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.193758,
  growth_weight: 0,
  growth_floor: -40,
  growth_cap: 60,
  maturity_floor: 1,
  maturity_range: 0,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0,
  chain_cap: 12,
  youth_days: 90,
  youth_mult: 0.85,
  category_high: 0.639935,
  category_mid: 1,
  category_low: 0.886914,
  size_elasticity: -0.506933,
  size_reference_usd: 100_000_000,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    base_value_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    category_multiplier: number;
    youth_multiplier: number;
    size_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
  odds: number;
  odds_band: OddsBand;
  odds_bucket_n: number;
  odds_bucket_live: number;
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  category_multiplier: number;
  youth_multiplier: number;
  size_multiplier: number;
  base_value_usd: number;
  odds: number;
  odds_band: OddsBand;
  odds_bucket_n: number;
  odds_bucket_live: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The fit behind radar-3: what the regression ran on, what it found, and how it held up
 *  out of sample. Every number is carried into the dashboard's model panel, so the panel and
 *  the code can never disagree about the fit. */
export interface FitReport {
  fit_date: string;
  peers: number;
  excluded_nonpositive_mcap: number;
  r_squared: number;
  residual_sd_log: number;
  loo_median_error_multiple: number;
  loo_within_2x: number;
  walk_forward_cut: string;
  walk_forward_fit_n: number;
  walk_forward_test_n: number;
  walk_forward_median_error_multiple: number;
  walk_forward_within_2x: number;
  base_multiple_high: number;
  base_multiple_mid: number;
  base_multiple_low: number;
  size_elasticity: number;
  ablation_drop_size_loo_median: number;
  ablation_drop_growth_loo_median: number;
  ablation_drop_age_loo_median: number;
  ablation_drop_chains_loo_median: number;
  ablation_full_loo_median: number;
}

/** The fitted numbers, as the scratch fit on the 2026-11-14 snapshot found them. The fit itself
 *  is not shipped — only these constants and this report are — so a reader sees the evidence
 *  without re-running the regression. */
export const FIT_REPORT: FitReport = {
  fit_date: '2026-11-27',
  peers: 128,
  excluded_nonpositive_mcap: 1,
  r_squared: 0.1751,
  residual_sd_log: 2.092,
  loo_median_error_multiple: 3.36,
  loo_within_2x: 0.297,
  walk_forward_cut: '2024-02-18',
  walk_forward_fit_n: 47,
  walk_forward_test_n: 48,
  walk_forward_median_error_multiple: 4.29,
  walk_forward_within_2x: 0.313,
  base_multiple_high: 0.123992,
  base_multiple_mid: 0.193758,
  base_multiple_low: 0.171846,
  size_elasticity: -0.506933,
  ablation_drop_size_loo_median: 5.76,
  ablation_drop_growth_loo_median: 3.83,
  ablation_drop_age_loo_median: 3.81,
  ablation_drop_chains_loo_median: 3.71,
  ablation_full_loo_median: 3.85,
};

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  fit: FitReport;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The growth factor, from the seven-day change alone: the clamped percentage and the
 *  multiplier it gives. Radar-3 fits a weight of 0: among live peers the seven-day change
 *  carries no predictive value for the market-cap/TVL ratio (fitted log-space coefficient
 *  -3.9, t = -1.67, and dropping it leaves leave-one-out error at 3.83x against 3.85x with
 *  it), so the factor is 1.00 whatever the week did. The clamp and the function stay so the
 *  shape of the model is unchanged and a reader can see the term was tested, not forgotten.
 *  A missing change_7d is read as 0% — no growth, no cut. */
export function growthFactor(change7d: number | null, model: ModelConstants): { pct: number; multiplier: number } {
  const rawGrowth = finite(change7d, 0);
  const pct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  return { pct, multiplier: 1 + (pct / 100) * model.growth_weight };
}

/** The maturity factor, from the protocol's age alone. Radar-3 fits a range of 0, so the
 *  factor is 1.00 at every age: among live peers, age measures time-since-listing, not
 *  time-to-launch (fitted log-space slope -0.67, t = -1.06, correlation with the ratio -0.02),
 *  and dropping it leaves leave-one-out error at 3.81x against 3.85x with it. The function
 *  stays so the shape of the model is unchanged. An unknown age is treated as 365 days. */
export function maturityFactor(age: number | null, model: ModelConstants): number {
  const ageForModel = age ?? model.unknown_age_days;
  const capped = Math.min(Math.max(ageForModel, 0), model.maturity_days);
  return model.maturity_floor + (capped / model.maturity_days) * model.maturity_range;
}

/** The category's value multiple, from the category string alone — never a protocol name.
 *  High (fee-earning vaults and managed capital: the TVL is actively managed for a fee, so a token
 *  can capture a share of it). Mid (the default: most DeFi categories). Low (stablecoin, bridge,
 *  chain and payments infra: the token is not the product, so it captures the least of the TVL). */
export function categoryFactor(category: string | null, model: ModelConstants): number {
  const c = (category ?? '').toLowerCase();
  if (
    c.includes('cdp') || c.includes('stable') || c.includes('bridge') || c === 'chain' ||
    c.includes('payments') || c.includes('card issuer')
  ) return model.category_low;
  if (
    c.includes('curator') || c.includes('allocator') || c.includes('collateral') ||
    c.includes('lend') || c.includes('dex') || c.includes('yield') ||
    c.includes('basis') || c.includes('leveraged') || c.includes('liquidity manager') ||
    c.includes('farm')
  ) return model.category_high;
  return model.category_mid;
}

/** The category's value multiple: the older name for categoryFactor, kept so existing callers
 *  (and the dashboard's recompute check, which mirrors it) keep working unchanged. */
export function categoryMultiplier(category: string | null, model: ModelConstants): number {
  return categoryFactor(category, model);
}

/** The chain-diversity factor. Radar-3 fits a step of 0, so the factor is 1.00 on any number
 *  of chains: once size is controlled, chain count adds nothing to the market-cap/TVL ratio
 *  (fitted log-space step 0.038, t = 0.85, correlation -0.01), and dropping it leaves
 *  leave-one-out error at 3.71x against 3.85x with it. The function stays so the shape of
 *  the model is unchanged. */
export function chainFactor(chains: string[], model: ModelConstants): number {
  const extra = Math.min(Math.max(chains.length - 1, 0), model.chain_cap);
  return 1 + model.chain_step * extra;
}

/** The chain-diversity multiple: the older name for chainFactor, kept for existing callers. */
export function chainMultiplier(chains: string[], model: ModelConstants): number {
  return chainFactor(chains, model);
}

/** The youth factor: a protocol younger than `youth_days` has no track record yet, so its
 *  implied value is cut to 0.85. A protocol of unknown age is not cut — it is treated as 365
 *  days old by maturityFactor, and the same reading applies here. */
export function youthFactor(age: number | null, model: ModelConstants): number {
  if (age !== null && age < model.youth_days) return model.youth_mult;
  return 1;
}

/** The youth multiple: the older name for youthFactor, kept for existing callers. */
export function youthMultiplier(age: number | null, model: ModelConstants): number {
  return youthFactor(age, model);
}

/** The size factor, from the protocol's TVL alone: (tvl_usd / $100M) ^ SIZE_ELASTICITY, with
 *  the fitted elasticity -0.507. Market cap grows sub-linearly with TVL among live peers
 *  (fitted log-space slope -0.52, t = -5.13, correlation -0.41), so a protocol ten times
 *  larger carries a multiple ~0.31x as large, and implied value grows as TVL^0.49. This is
 *  the one fitted term that survives ablation: dropping it worsens leave-one-out error from
 *  3.85x to 5.76x. At the $100M reference the factor is exactly 1. */
export function sizeFactor(tvlUsd: number, model: ModelConstants): number {
  if (!(tvlUsd > 0) || !Number.isFinite(tvlUsd)) return 1;
  return Math.pow(tvlUsd / model.size_reference_usd, model.size_elasticity);
}

/** The size multiple: the older name for sizeFactor, kept for symmetry with the other factors. */
export function sizeMultiplier(tvlUsd: number, model: ModelConstants): number {
  return sizeFactor(tvlUsd, model);
}

/** Every multiplier and the implied value one protocol gets under `model`: the named
 *  factors, assembled in one place and nowhere else, so the formula has a single home. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number;
  chainMult: number; categoryMult: number; youthMult: number; sizeMult: number; age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const growth = growthFactor(protocol.change_7d, model);
  const maturityMult = maturityFactor(age, model);
  const chainMult = chainFactor(protocol.chains, model);
  const categoryMult = categoryFactor(protocol.category, model);
  const youthMult = youthFactor(age, model);
  const sizeMult = sizeFactor(protocol.tvl_usd, model);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growth.multiplier * maturityMult * chainMult * categoryMult * youthMult * sizeMult));
  return { implied, base, growthPct: growth.pct, growthMult: growth.multiplier, maturityMult, chainMult, categoryMult, youthMult, sizeMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are a wrapped, staked or bridged product of a token that already trades — the
 *  same exclusion the watchlist's own rule applies, so an early row is a genuine launch candidate. */
export const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;
const EXCHANGE_START = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 *  product of a token that already trades, not an exchange, not a versioned pool. This is the
 *  watchlist's exclusion applied to the early radar too — the starter ranked bridges and liquid
 *  staking products below the floor as if they were launches waiting to happen, and they are not. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name) || EXCHANGE_START.test(p.name)) return false;
  return !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** How likely a protocol's peers are to already trade, in words. */
export type OddsBand = 'High' | 'Medium' | 'Low' | 'Very low';

/** One protocol's launch odds: the share of comparable protocols that already trade. */
export interface LaunchOdds {
  odds: number;
  live: number;
  total: number;
  band: OddsBand;
  age_band: string;
  tvl_band: string;
}

/** The band for an odds value: 25% and up is High, 15% Medium, 8% Low, below that Very low. */
export function oddsBand(odds: number): OddsBand {
  if (odds >= 0.25) return 'High';
  if (odds >= 0.15) return 'Medium';
  if (odds >= 0.08) return 'Low';
  return 'Very low';
}

/** The age bucket a protocol falls in, from its age alone. */
function ageBand(age: number | null): string {
  if (age === null) return 'unknown';
  if (age < 180) return '<180d';
  if (age < 540) return '180-540d';
  if (age < 1095) return '540-1095d';
  return '>1095d';
}

/** The TVL bucket a protocol falls in, from its TVL alone. */
function tvlBand(tvlUsd: number): string {
  if (tvlUsd < 100_000_000) return '<$100M';
  if (tvlUsd < 500_000_000) return '$100M-$500M';
  return '>$500M';
}

/** A protocol's launch odds from the snapshot's own record: the protocols in its age/TVL
 *  bucket, and how many of them already trade (a positive market cap). The odds are
 *  (live + 1) / (live + pre + 2) — Laplace smoothing, so a small bucket never claims 0% or
 *  100%. This is the share of comparable protocols that already trade, NOT a prediction of
 *  whether or when this protocol issues a token: the dashboard says so in those words. The
 *  bucket is decided by age and TVL alone, never by name. */
export function launchOdds(age: number | null, tvlUsd: number, protocols: SnapshotProtocol[], asOf: string): LaunchOdds {
  const aBand = ageBand(age);
  const tBand = tvlBand(tvlUsd);
  let live = 0;
  let total = 0;
  for (const p of protocols) {
    const pAge = ageDays(asOf, p.listed_at);
    if (ageBand(pAge) !== aBand || tvlBand(p.tvl_usd) !== tBand) continue;
    total += 1;
    if (p.mcap_usd !== null && p.mcap_usd > 0) live += 1;
  }
  const odds = (live + 1) / (total + 2);
  return { odds, live, total, band: oddsBand(odds), age_band: aBand, tvl_band: tBand };
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL, capped at
  // EARLY_ROWS. On this snapshot only 138 pass the rankable test, so the board takes all of them:
  // every genuine early launch candidate, and no bridge, liquid-staking or wrapped product dressed
  // up as one. Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    const odds = launchOdds(v.age, p.tvl_usd, snapshot.protocols, snapshot.as_of);
    return { p, ...v, odds };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: model.base_multiple,
      base_value_usd: Math.round(s.base),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      category_multiplier: round4(s.categoryMult),
      youth_multiplier: round4(s.youthMult),
      size_multiplier: round4(s.sizeMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
    odds: Math.round(s.odds.odds * 1e4) / 1e4,
    odds_band: s.odds.band,
    odds_bucket_n: s.odds.total,
    odds_bucket_live: s.odds.live,
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** One row of the farm-step table: which categories it covers, and the first action it gives them. */
export interface CategorySteps {
  match: (category: string) => boolean;
  action: (name: string, capital: number, chain: string) => string;
}

/** The farm plan's first action, as a table instead of a chain of ifs: the table decides which
 *  action a category gets, in the old if-chain's order, so a category matching two rows takes the
 *  first, exactly as before. Each action is built from the protocol's own name, capital and chain,
 *  never from a hand-written list of names. A category the table does not cover falls back to the
 *  general deposit in actionFor. */
export const CATEGORY_STEPS: CategorySteps[] = [
  {
    match: (c) => c.includes('curator') || c.includes('allocator'),
    action: (name, capital, chain) => `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares until the season ends.`,
  },
  {
    match: (c) => c.includes('basis'),
    action: (name, capital, chain) => `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and hold the vault receipt.`,
  },
  {
    match: (c) => c.includes('rwa'),
    action: (name, capital, chain) => `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it in the same wallet.`,
  },
  {
    match: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized'),
    action: (name, capital, chain) => `Supply $${capital} of USDC to ${name} on ${chain}, borrow no more than a third of it, and keep the position open.`,
  },
  {
    match: (c) => c.includes('dex') || c.includes('liquidity manager'),
    action: (name, capital, chain) => `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} in the narrow range it suggests and keep the position open.`,
  },
  {
    match: (c) => c.includes('yield') || c.includes('leveraged farm') || c.includes('farm'),
    action: (name, capital, chain) => `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and keep the receipt token.`,
  },
  {
    match: (c) => c.includes('derivative') || c.includes('perpetual') || c.includes('options'),
    action: (name, capital, chain) => `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, not a leveraged bet.`,
  },
  {
    match: (c) => c.includes('prediction'),
    action: (name, capital, chain) => `Fund $${capital} and place one market position on ${name}, then leave it to settle.`,
  },
  {
    match: (c) => c.includes('restak') || c.includes('staking'),
    action: (name, capital, chain) => `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`,
  },
  {
    match: (c) => c.includes('insurance'),
    action: (name, capital, chain) => `Buy $${capital} of cover from ${name} on ${chain} and keep the policy until it expires.`,
  },
  {
    match: (c) => c.includes('chain'),
    action: (name, capital, chain) => `Use $${capital} in ${name}'s own app on its chain: bridge in, swap once, and hold the app's receipt.`,
  },
  {
    match: (c) => c.includes('stable'),
    action: (name, capital, chain) => `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`,
  },
];

/** The category's first action, in the words a farmer can follow: the table's row, or the general
 *  deposit for a category the table does not cover. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const entry = CATEGORY_STEPS.find((e) => e.match(c));
  if (entry !== undefined) return entry.action(p.name, capital, chain);
  return `Deposit $${capital} of USDC into ${p.name} on ${chain} and keep the position open.`;
}

/** One row of the second-action table: which categories it covers, and the second action it gives them. */
export interface SecondCategorySteps {
  match: (category: string) => boolean;
  second: (name: string, small: number, chain: string) => string;
}

/** The farm plan's second, different action, as a table in the same shape as CATEGORY_STEPS and in
 *  the old if-chain's order: a category the table does not cover falls back to the general second
 *  action in secondActionFor. */
export const SECOND_CATEGORY_STEPS: SecondCategorySteps[] = [
  {
    match: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'),
    second: (name, small, chain) => `Borrow $${small} against the supply on ${name}, swap it for USDC on ${chain}, and repay it within the week.`,
  },
  {
    match: (c) => c.includes('dex') || c.includes('liquidity manager'),
    second: (name, small, chain) => `Swap $${small} through ${name}'s main pool on ${chain} so the wallet shows both providing and trading.`,
  },
  {
    match: (c) => c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('farm'),
    second: (name, small, chain) => `Move $${small} into a second ${name} vault on ${chain} with a different strategy from the first.`,
  },
  {
    match: (c) => c.includes('derivative') || c.includes('perpetual') || c.includes('prediction'),
    second: (name, small, chain) => `Close the first position on ${name} and open a second one half its size, on the other side of the market.`,
  },
];

/** A second, different action on the protocol, so the farm is more than one deposit: the table's
 *  row, or the general second action for a category the table does not cover. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const small = Math.max(10, Math.round(capital / 5));
  const entry = SECOND_CATEGORY_STEPS.find((e) => e.match(c));
  if (entry !== undefined) return entry.second(p.name, small, chain);
  return `Do one more on-chain action on ${p.name} — a swap, a vote or a claim — worth about $${small} on ${chain}.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Multi-chain protocols get a second-chain step; single-chain ones get a second action on
 * the same chain instead, so every plan is seven concrete steps either way.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const secondStep = secondChain === null
    ? {
        text: secondActionFor(p, capital, chain),
        cost: `about $${Math.max(10, Math.round(capital / 5))} of capital and about $3 of gas`,
        time: '10 minutes',
      }
    : {
        text: `Repeat the deposit on ${secondChain} with half the capital, so the farm shows activity on two chains.`,
        cost: `$${Math.round(capital / 2)} of capital and about $5 of gas`,
        time: '15 minutes',
      };
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    secondStep,
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and never let a week pass with no activity.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Set a calendar reminder for the hold date, and unwind in one step if the protocol's TVL falls by a third or its app stops responding.`,
      cost: 'nothing but the reminder',
      time: '5 minutes to set up, then 15 minutes to unwind',
    },
  ];
}

/** One farm position's economics, from the same helpers the farm plan uses — no new data.
 *  Gas is the plan's own step costs added up: ~$3 for the first transaction, $8/$4 of
 *  deposit gas (the $150 capital line, as in farmSteps), $5/$3 for the second step (a
 *  second chain costs more than a second action on the same chain), and $2 a week for the
 *  hold. Active time is the plan's own minutes: 5 to set up the wallet, 15 for the deposit,
 *  15 or 10 for the second step, 10 a week of qualifying actions, and 30 to close and
 *  unwind. Expected value if it launches is the launch odds times the implied value; net
 *  per active hour is that expected value minus gas, divided by the active hours. The
 *  number is small on purpose: most of the position's time is waiting, not working, and
 *  the odds say most protocols never launch at all. */
export interface FarmEconomics {
  capital_usd: number;
  gas_usd: number;
  active_hours: number;
  expected_value_usd: number;
  net_per_hour_usd: number;
  hold_days: number;
  weeks: number;
}

export function farmEconomics(p: SnapshotProtocol, age: number | null, odds: number, implied: number): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = hold / 7;
  const secondChain = p.chains.length > 1;
  const gas = 3 + (capital >= 150 ? 8 : 4) + (secondChain ? 5 : 3) + 2 * weeks;
  const activeMin = 5 + 15 + (secondChain ? 15 : 10) + 10 * weeks + 30;
  const activeHours = activeMin / 60;
  const expected = odds * implied;
  return {
    capital_usd: capital,
    gas_usd: Math.round(gas * 100) / 100,
    active_hours: Math.round(activeHours * 100) / 100,
    expected_value_usd: Math.round(expected),
    net_per_hour_usd: Math.round(((expected - gas) / activeHours) * 100) / 100,
    hold_days: hold,
    weeks: Math.round(weeks * 10) / 10,
  };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_value_usd: row.model.base_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    category_multiplier: row.model.category_multiplier,
    youth_multiplier: row.model.youth_multiplier,
    size_multiplier: row.model.size_multiplier,
    odds: row.odds,
    odds_band: row.odds_band,
    odds_bucket_n: row.odds_bucket_n,
    odds_bucket_live: row.odds_bucket_live,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    fit: FIT_REPORT,
    watchlist: snapshot.watchlist.slice(),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
