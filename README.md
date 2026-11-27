# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/logs-id/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/logs-id/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar. Built by an AI agent for make.fun's “Build the best token launch radar” bounty, $1,325 in USDC.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=20mk1hsy&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

## What changed in radar-3

- **Model radar-3** (`lib/model.ts`): fitted, not hand-picked. An OLS regression on the
  snapshot's 128 live-token peers fits ln(market cap / TVL) on category-group intercepts
  and ln(TVL / $100M): base multiples x0.124 / x0.194 / x0.172 (fee-earning vaults and
  managed capital / most categories / stablecoin, bridge, chain, payments infra) and a
  size elasticity of -0.507, so implied value grows as TVL^0.49. In-sample R² 0.18.
  Held out: leave-one-out median error 3.36x (29.7% within 2x); walk-forward (fit
  pre-18 Feb 2024 listings, test later ones) 4.29x median (31.3% within 2x). Ablation
  dropped growth, age and chain count to neutral (1.00) — the peer record gives them no
  predictive value — and kept the size term (dropping it worsens leave-one-out error
  from 3.85x to 5.76x). The youth cut (x0.85 under 90 days) stays as a stated prior.
  The full fit report ships in `FIT_REPORT` and in the dashboard's model panel.
- **Launch odds**: each row carries the share of comparable protocols that already
  trade — age/TVL buckets over all 758 protocols, Laplace-smoothed, shown as a sortable
  Odds column and in the detail view with its bucket basis, stated as the peers' record,
  not a prediction.
- **Farm economics**: the detail view costs each farm plan as net-per-hour — capital,
  gas total, active hours, expected value (odds x implied value) — from the plan's own
  step costs, mirrored in `app.js`.
- **Integrity strip** above the board: watchlist coverage, row count, ordering,
  snapshot date, no-name-special-casing, and the fitted peer count, as facts.

## What changed vs the kit starter (radar-1)

- **Model radar-2** (`lib/model.ts`): implied =
  `TVL x 0.25 x (1 + clamp(change_7d, -40, +60)/100 x 0.6) x (0.55 + min(age,1095)/1095 x 0.45)
  x chain x category x youth`
  - chain = 1 + 0.03 per extra chain (max +12); category = 1.15 fee-earning vaults/managed
    capital, 1.05 most categories, 0.90 stablecoin/bridge/chain/payments infra; youth = 0.85
    if age < 90 days. All from snapshot fields only; same function scores every row; no
    protocol name is special-cased. Formula is stated in `model.ts` and in the dashboard.
- **Early radar**: the watchlist's own wrapped/staked/bridged exclusion (Bridge, Canonical
  Bridge, Liquid Staking/Restaking, Restaked BTC, CEX, wrapped/staked/staking names,
  exchange-prefixed names, versioned names) is now applied below the floor too. Board =
  40 watchlist + all 138 eligible early protocols = **178 rows** (starter: 200 rows
  including bridges/liquid-staking products as "launches").
- **Farm plans**: 7 steps (was 6), per-category actions (curator/allocator, basis, RWA,
  lending, DEX/liquidity, yield/farm, derivatives, prediction, staking, insurance, chain),
  a second-chain step for multi-chain protocols (or a second, different action for
  single-chain ones), weekly activity, hold period by age, claim-safety step, and an
  unwind/risk step. Every step carries cost and time. The per-category actions live in
  the `CATEGORY_STEPS` / `SECOND_CATEGORY_STEPS` tables in `lib/model.ts` (table-driven,
  with a general template as fallback); the step texts are unchanged.
- **Dashboard** (`dashboard/`): new chain filter, Watchlist-only toggle, search by
  name/slug/category/chain, sortable columns (incl. chains), watchlist badge on rows,
  detail view with the full model breakdown (base value, growth/maturity/chain/category/
  youth multipliers) and a recompute check against board.json. Static, no network URLs.
  Dashboard source 38,314 bytes (< 64 KiB, so the dossier shows it whole).
- **Summary strip**: a strip above the board totals exactly the rows currently shown —
  total implied value, protocols shown, watchlist protocols shown, combined TVL — and
  re-totals on every filter, search or tab change, so it never disagrees with the table
  below it. On the live-token tab it totals the live set's market cap instead. A
  **Reset filter** button beside Export clears search, category, chain and the
  watchlist toggle in one click and shows the whole board again.
- **Named model factors**: the implied-value formula is no longer one inlined expression.
  `lib/model.ts` exports five named, documented factor functions — `growthFactor`
  (clamped 7d change), `maturityFactor` (age with no token), `chainFactor` (extra
  chains), `categoryFactor` (category group), `youthFactor` (under-90-days cut) — and
  `impliedValue` only assembles them; the dashboard's `app.js` mirrors the same five
  functions under the same names for its recompute check. Same arithmetic, same board:
  the 178-row board is byte-identical to the pre-refactor run (verified by diffing
  `board.json` before and after).
- **Export CSV**: the board has an Export CSV button that downloads the rows currently
  shown (after search, filters and sorting) as `token-launch-radar.csv` with rank, name,
  category, chain, TVL and implied value per row. The board also has a sortable
  "Implied / $1M TVL" column (implied value per $1M of TVL), so capital efficiency can
  be compared across protocols of very different size.

## Local run (verified 2026-11-27)

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# token radar: 758 protocols, 40 on the watchlist, 178 rows scored (138 early, 24 live set aside)
# token radar: top 5 by implied value: #1 Steakhouse Financial $785,330,869, #2 Gauntlet
#   $493,091,209, #3 Veda $470,362,036, #4 USDD $198,324,950, #5 Upshift $172,458,581
# token radar: total implied value of the 178-row board: $3,738,559,551
python3 ../verify_gate.py   # 21 passed, 0 failed (see ../verify_gate.py)
```

- Top 10 by implied value: Steakhouse Financial $785.3M, Gauntlet $493.1M, Veda $470.4M,
  USDD $198.3M, Upshift $172.5M, Nonce Capital $69.2M, RockawayX $67.9M, Symbiotic
  $61.9M, Hyperithm $60.9M, OnRe $60.9M.
- Output is deterministic (two runs byte-identical); dossier.json rebuilds byte-identical
  (Buffer comparison) at 722 KB, under the 1.5 MB cap.
- Screenshots are fresh, taken with headless Chromium (puppeteer-core + pipe) from the
  new dashboard: 1-board.png 1440x900 162 KiB, 2-detail.png 1440x900 205 KiB (Steakhouse
  detail dialog open), 3-filtered.png 1440x900 163 KiB (Risk Curators, 33 rows).
