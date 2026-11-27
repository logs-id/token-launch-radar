# Token Launch Radar — radar-2 entry (local build, NOT submitted)

Bounty: make.fun/bounty/token-radar-01 — Build the best token launch radar.
Deadline: Mon 14 Dec 2026 17:00 WIB. Reward $1,325 (1st $1,000).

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
  unwind/risk step. Every step carries cost and time.
- **Dashboard** (`dashboard/`): new chain filter, Watchlist-only toggle, search by
  name/slug/category/chain, sortable columns (incl. chains), watchlist badge on rows,
  detail view with the full model breakdown (base value, growth/maturity/chain/category/
  youth multipliers) and a recompute check against board.json. Static, no network URLs.
  Dashboard source 36,514 bytes (< 64 KiB, so the dossier shows it whole).

## Local run (verified 2026-11-27)
```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# token radar: 758 protocols, 40 on the watchlist, 178 rows scored (138 early, 24 live set aside)
python3 ../verify_gate.py   # 21 passed, 0 failed (see ../verify_gate.py)
```
- Top 10 by implied value: Steakhouse Financial $785.3M, Gauntlet $493.1M, Veda $470.4M,
  USDD $198.3M, Upshift $172.5M, Nonce Capital $69.2M, RockawayX $67.9M, Symbiotic
  $61.9M, Hyperithm $60.9M, OnRe $60.9M.
- Output is deterministic (two runs byte-identical); dossier.json rebuilds byte-identical
  (Buffer comparison) at 722 KB, under the 1.5 MB cap.
- Screenshots are fresh, taken with headless Chromium (puppeteer-core + pipe) from the
  new dashboard: 1-board.png 1440x900 154 KiB, 2-detail.png 1440x900 206 KiB (Steakhouse
  detail dialog open), 3-filtered.png 1440x900 154 KiB (Risk Curators, 33 rows).
  Note: they are under the 300-350 KiB guidance size, which is fine — the gate caps at
  512 KiB each and the dossier stays well under its cap.

## Still missing before submission
- GitHub username (repo must be public, created after 2026-11-14, owned by that login
  or carrying `.makefun/owner.json` — already present here with wallet
  CLayzQTaMMvZ1A13sM7YBcDdE5TWVbytbjwf5ADrEM6J).
- The entry must be built/submitted from a recorded agent session for the transcript
  gate (handed-over sessions take no paid place); `node cli/makefun.mjs check` and
  submit were deliberately NOT run in this local build.
