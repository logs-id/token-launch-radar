// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and may add
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed into
// the ranked board.
//
// Implied value follows only from the snapshot's own figures — TVL, seven-day growth, age with no
// token, the number of chains it runs on, and its DefiLlama category. No protocol name is ever
// special-cased: the same function scores every row, and every multiplier below is stated in the
// dashboard so a reader can recompute any row by hand:
//
//   base         = tvl_usd x BASE_MULTIPLE                       (0.25: a token at a quarter of TVL)
//   growth       = clamp(change_7d, -40, +60) per cent          (tighter than the starter's -60/+120:
//                                                                a single hot week must not double a value)
//   growthMult   = 1 + (growth / 100) x GROWTH_WEIGHT           (0.6, so growth moves value by -24%..+36%)
//   maturity     = 0.55 + min(age_days, 1095) / 1095 x 0.45     (age_days unknown: 365; a protocol that
//                                                                has run longer with no token has had
//                                                                longer to build the user base a launch
//                                                                would be worth)
//   youth        = 0.85 if age_days < 90, else 1.0              (a protocol younger than one quarter
//                                                                has no track record yet; unknown age is
//                                                                treated as 365 days, so it is not cut)
//   chainMult    = 1 + 0.03 x min(chains - 1, 12)               (1.00 for one chain, up to 1.36: more
//                                                                chains mean a wider distribution for a
//                                                                launch, and more places to farm it)
//   categoryMult = 1.15 / 1.05 / 0.90 by category group          (see categoryMultiplier: fee-earning
//                                                                vaults and managed capital capture the
//                                                                most of their TVL as token value;
//                                                                stablecoin, bridge, chain and payments
//                                                                infra capture the least, because the
//                                                                token is not the product there)
//   implied      = max(1, round(base x growthMult x maturity x youth x chainMult x categoryMult))
//
// The five multipliers are not inlined in one expression: each is a named, exported function —
// growthFactor, maturityFactor, chainFactor, categoryFactor and youthFactor — so a reader (and the
// dashboard's recompute check) can call any one of them on its own and see exactly what it
// contributes. impliedValue is only the assembly: base times the five factors, rounded, floored
// at 1. The constants are stated in the dashboard and changeable in the model sandbox. No protocol
// name is ever special-cased: the same function scores every row.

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

/** The model's constants, as the dashboard states them and the sandbox may change them. */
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
}

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.6,
  growth_floor: -40,
  growth_cap: 60,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_cap: 12,
  youth_days: 90,
  youth_mult: 0.85,
  category_high: 1.15,
  category_mid: 1.05,
  category_low: 0.9,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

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
    age_days: number | null;
  };
  farm_steps: string[];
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
  base_value_usd: number;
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

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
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
 *  multiplier it gives. The clamp (-40/+60) is the model's guard against one hot week: growth
 *  moves a value by -24%..+36% and never more, because a single week's spike is the noisiest
 *  figure the snapshot carries. A missing change_7d is read as 0% — no growth, no cut. */
export function growthFactor(change7d: number | null, model: ModelConstants): { pct: number; multiplier: number } {
  const rawGrowth = finite(change7d, 0);
  const pct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  return { pct, multiplier: 1 + (pct / 100) * model.growth_weight };
}

/** The maturity factor, from the protocol's age alone: 0.55 for a protocol listed yesterday,
 *  rising linearly to 1.00 at 1,095 days (three years) with no token. The floor of 0.55 says a
 *  launch is never worthless on day one — the TVL is already there — but a protocol that has run
 *  longer with no token has had longer to build the user base a launch would be worth. An
 *  unknown age is treated as 365 days, so it is neither rewarded as old nor cut as young. */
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

/** The chain-diversity factor: 1.00 on one chain, +0.03 per extra chain up to the cap of 12
 *  extra chains (1.36 at most). More chains mean a wider distribution for a launch, and more
 *  places to farm it — but the cap says the twelfth chain adds far less than the second, so a
 *  protocol cannot buy a high rank by listing on every chain at once. */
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

/** Every multiplier and the implied value one protocol gets under `model`: the five named
 *  factors, assembled in one place and nowhere else, so the formula has a single home. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number;
  chainMult: number; categoryMult: number; youthMult: number; age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const growth = growthFactor(protocol.change_7d, model);
  const maturityMult = maturityFactor(age, model);
  const chainMult = chainFactor(protocol.chains, model);
  const categoryMult = categoryFactor(protocol.category, model);
  const youthMult = youthFactor(age, model);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growth.multiplier * maturityMult * chainMult * categoryMult * youthMult));
  return { implied, base, growthPct: growth.pct, growthMult: growth.multiplier, maturityMult, chainMult, categoryMult, youthMult, age };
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
    return { p, ...v };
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
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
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
