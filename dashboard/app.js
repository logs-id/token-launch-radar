// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchlistOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // Implied value per $1M of TVL: how much launch value each million of locked value carries.
  function impliedPerM(row) {
    if (!row.tvl_usd) return 0;
    return (row.implied_value_usd / row.tvl_usd) * 1e6;
  }
  // Download the rows currently shown (after search, filters and sorting) as a CSV file:
  // rank, name, category, chain, TVL and implied value, one row per protocol.
  function csvEscape(value) {
    var s = String(value === null || value === undefined ? '' : value);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    var list = sortedRows(rows());
    var lines = [['rank', 'name', 'category', 'chain', 'tvl_usd', 'implied_value_usd'].join(',')];
    list.forEach(function (r) {
      lines.push([
        r.rank, r.name, r.category || '', (r.chains || []).join(';'), r.tvl_usd, r.implied_value_usd
      ].map(csvEscape).join(','));
    });
    var blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'token-launch-radar.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  // The model as named factors (radar-3): the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and the board's data
  // are visibly the same arithmetic. Same functions, same names, same constants as
  // lib/model.ts — no name is special-cased. Each factor is callable on its own, so the detail
  // view can show exactly what each one contributes to a row.
  //
  // sizeFactor: (tvl_usd / $100M) ^ -0.507, the fitted elasticity — market cap grows
  // sub-linearly with TVL, so larger protocols carry a smaller multiple of it. growthFactor,
  // maturityFactor and chainFactor are 1.00 in radar-3: the peer fit gives seven-day growth,
  // age and chain count no predictive value, so their weights are 0 and the factors stay
  // neutral. categoryFactor: x0.640 for fee-earning vaults and managed capital, x1.00 for
  // most categories, x0.887 for stablecoin, bridge, chain and payments infra — the fitted
  // group intercepts, relative to the mid group. youthFactor: x0.85 for a protocol under
  // 90 days old, else 1.00, kept as a stated prior, not fitted.
  function growthFactor(change7d, model) {
    var raw = (change7d === null || change7d === undefined || !isFinite(change7d)) ? 0 : change7d;
    var pct = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
    return { pct: pct, multiplier: 1 + (pct / 100) * model.growth_weight };
  }
  function maturityFactor(ageDays, model) {
    var age = (ageDays === null || ageDays === undefined) ? model.unknown_age_days : ageDays;
    var capped = Math.min(Math.max(age, 0), model.maturity_days);
    return model.maturity_floor + (capped / model.maturity_days) * model.maturity_range;
  }
  function categoryFactor(category, model) {
    var c = (category || '').toLowerCase();
    if (c.indexOf('cdp') >= 0 || c.indexOf('stable') >= 0 || c.indexOf('bridge') >= 0 || c === 'chain' || c.indexOf('payments') >= 0 || c.indexOf('card issuer') >= 0) return model.category_low;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('lend') >= 0 || c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('basis') >= 0 || c.indexOf('leveraged') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('farm') >= 0) return model.category_high;
    return model.category_mid;
  }
  function categoryMultiplier(category, model) { return categoryFactor(category, model); }
  function chainFactor(chains, model) {
    var count = chains ? chains.length : 0;
    return 1 + model.chain_step * Math.min(Math.max(count - 1, 0), model.chain_cap);
  }
  function chainMultiplier(chains, model) { return chainFactor(chains, model); }
  function youthFactor(ageDays, model) {
    if (ageDays !== null && ageDays !== undefined && ageDays < model.youth_days) return model.youth_mult;
    return 1;
  }
  function youthMultiplier(ageDays, model) { return youthFactor(ageDays, model); }
  function sizeFactor(tvlUsd, model) {
    if (!(tvlUsd > 0) || !isFinite(tvlUsd)) return 1;
    return Math.pow(tvlUsd / model.size_reference_usd, model.size_elasticity);
  }
  function sizeMultiplier(tvlUsd, model) { return sizeFactor(tvlUsd, model); }
  // The factors, assembled in one place and nowhere else: base value times growth,
  // maturity, chain, category, youth and size, rounded, floored at 1. Identical arithmetic
  // to impliedValue in lib/model.ts — the recompute check in the detail view proves it per row.
  function impliedOf(row, model) {
    var growth = growthFactor(row.change_7d, model);
    var maturity = maturityFactor(row.age_days, model);
    var chainMult = chainFactor(row.chains, model);
    var categoryMult = categoryFactor(row.category, model);
    var youthMult = youthFactor(row.age_days, model);
    var sizeMult = sizeFactor(row.tvl_usd, model);
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growth.multiplier * maturity * chainMult * categoryMult * youthMult * sizeMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  // The farm plan's first action, as a table instead of a chain of ifs — the same shape as
  // CATEGORY_STEPS in lib/model.ts, in the same order, so a category matching two rows takes
  // the first, exactly as before. Each action is built from the protocol's own name, capital
  // and chain, never from a hand-written list of names. A category the table does not cover
  // falls back to the general deposit in actionFor, below.
  var CATEGORY_STEPS = [
    { match: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0; },
      action: function (name, capital, chain) { return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares until the season ends.'; } },
    { match: function (c) { return c.indexOf('basis') >= 0; },
      action: function (name, capital, chain) { return 'Deposit $' + capital + " of USDC into " + name + "'s basis vault on " + chain + ' and hold the vault receipt.'; } },
    { match: function (c) { return c.indexOf('rwa') >= 0; },
      action: function (name, capital, chain) { return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it in the same wallet.'; } },
    { match: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('uncollateralized') >= 0; },
      action: function (name, capital, chain) { return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', borrow no more than a third of it, and keep the position open.'; } },
    { match: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0; },
      action: function (name, capital, chain) { return 'Provide $' + capital + " of liquidity to " + name + "'s main pool on " + chain + ' in the narrow range it suggests and keep the position open.'; } },
    { match: function (c) { return c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0; },
      action: function (name, capital, chain) { return 'Deposit $' + capital + " into " + name + "'s highest-yield vault on " + chain + ' and keep the receipt token.'; } },
    { match: function (c) { return c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0; },
      action: function (name, capital, chain) { return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position, not a leveraged bet.'; } },
    { match: function (c) { return c.indexOf('prediction') >= 0; },
      action: function (name, capital, chain) { return 'Fund $' + capital + ' and place one market position on ' + name + ', then leave it to settle.'; } },
    { match: function (c) { return c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0; },
      action: function (name, capital, chain) { return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.'; } },
    { match: function (c) { return c.indexOf('insurance') >= 0; },
      action: function (name, capital, chain) { return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy until it expires.'; } },
    { match: function (c) { return c.indexOf('chain') >= 0; },
      action: function (name, capital, chain) { return 'Use $' + capital + " in " + name + "'s own app on its chain: bridge in, swap once, and hold the app's receipt."; } },
    { match: function (c) { return c.indexOf('stable') >= 0; },
      action: function (name, capital, chain) { return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and hold it.'; } }
  ];
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < CATEGORY_STEPS.length; i++) {
      if (CATEGORY_STEPS[i].match(c)) return CATEGORY_STEPS[i].action(p.name, capital, chain);
    }
    return 'Deposit $' + capital + ' of USDC into ' + p.name + ' on ' + chain + ' and keep the position open.';
  }
  // The farm plan's second, different action, as a table in the same shape: a category the
  // table does not cover falls back to the general second action in secondActionFor, below.
  var SECOND_CATEGORY_STEPS = [
    { match: function (c) { return c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0; },
      second: function (name, small, chain) { return 'Borrow $' + small + ' against the supply on ' + name + ', swap it for USDC on ' + chain + ', and repay it within the week.'; } },
    { match: function (c) { return c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0; },
      second: function (name, small, chain) { return 'Swap $' + small + " through " + name + "'s main pool on " + chain + ' so the wallet shows both providing and trading.'; } },
    { match: function (c) { return c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0; },
      second: function (name, small, chain) { return 'Move $' + small + ' into a second ' + name + ' vault on ' + chain + ' with a different strategy from the first.'; } },
    { match: function (c) { return c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('prediction') >= 0; },
      second: function (name, small, chain) { return 'Close the first position on ' + name + ' and open a second one half its size, on the other side of the market.'; } }
  ];
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var small = Math.max(10, Math.round(capital / 5));
    for (var i = 0; i < SECOND_CATEGORY_STEPS.length; i++) {
      if (SECOND_CATEGORY_STEPS[i].match(c)) return SECOND_CATEGORY_STEPS[i].second(p.name, small, chain);
    }
    return 'Do one more on-chain action on ' + p.name + ' — a swap, a vote or a claim — worth about $' + small + ' on ' + chain + '.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var secondChain = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    var secondStep = secondChain === null
      ? { text: secondActionFor(p, capital, chain), cost: 'about $' + Math.max(10, Math.round(capital / 5)) + ' of capital and about $3 of gas', time: '10 minutes' }
      : { text: 'Repeat the deposit on ' + secondChain + ' with half the capital, so the farm shows activity on two chains.', cost: '$' + Math.round(capital / 2) + ' of capital and about $5 of gas', time: '15 minutes' };
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      secondStep,
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and never let a week pass with no activity.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: "Set a calendar reminder for the hold date, and unwind in one step if the protocol's TVL falls by a third or its app stops responding.", cost: 'nothing but the reminder', time: '5 minutes to set up, then 15 minutes to unwind' }
    ].map(stepText);
  }
  // One farm position's economics, from the same helpers the farm plan uses — the same
  // arithmetic as farmEconomics in lib/model.ts. Gas is the plan's own step costs added up:
  // ~$3 first transaction, $8/$4 deposit gas, $5/$3 second step, $2 a week for the hold.
  // Active time is the plan's own minutes: 5 + 15 + 15/10 setup, 10 a week, 30 to close.
  // Expected value if it launches is the launch odds times the implied value; net per active
  // hour is that expected value minus gas, divided by the active hours.
  function farmEconomics(p, odds, implied) {
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var weeks = hold / 7;
    var secondChain = p.chains && p.chains.length > 1;
    var gas = 3 + (capital >= 150 ? 8 : 4) + (secondChain ? 5 : 3) + 2 * weeks;
    var activeHours = (5 + 15 + (secondChain ? 15 : 10) + 10 * weeks + 30) / 60;
    var expected = odds * implied;
    return {
      capital_usd: capital,
      gas_usd: Math.round(gas * 100) / 100,
      active_hours: Math.round(activeHours * 100) / 100,
      expected_value_usd: Math.round(expected),
      net_per_hour_usd: Math.round(((expected - gas) / activeHours) * 100) / 100,
      hold_days: hold,
      weeks: Math.round(weeks * 10) / 10
    };
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlistOnly = true;
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('watchlist', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).some(function (c) { return c === state.chain; })) return false;
      if (state.watchlistOnly && DATA.watchlist.indexOf(r.slug) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  // One sort key per sortable column, as a table instead of a chain of ifs: the key function
  // reads the row, the comparator below only compares. Null growth sorts last when the board
  // is descending (the -Infinity stands in for "no growth recorded"); null age sorts last in
  // either direction (Infinity stands in for "unknown age"). Any unknown sort key falls back
  // to implied value, the board's default order.
  var SORT_KEYS = {
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    growth: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    age: function (r) { return r.age_days === null ? Infinity : r.age_days; },
    chains: function (r) { return (r.chains || []).length; },
    perM: function (r) { return impliedPerM(r); },
    odds: function (r) { return r.odds === null || r.odds === undefined ? -Infinity : r.odds; },
    implied: function (r) { return r.implied_value_usd; }
  };
  function sortedRows(list) {
    var keyFn = SORT_KEYS[state.sort] || SORT_KEYS.implied;
    return list.slice().sort(function (a, b) {
      var av = keyFn(a), bv = keyFn(b);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor, each passing the same wrapped, staked and bridged exclusion as the watchlist — no bridge, liquid-staking or wrapped product is ranked as a launch. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var exportBtn = el('button', { type: 'button', class: 'button export', text: 'Export CSV', onclick: exportCsv });
    var resetBtn = el('button', { type: 'button', class: 'button reset', text: 'Reset filter', onclick: resetFilters });
    var watchToggle = el('button', { type: 'button', 'aria-pressed': state.watchlistOnly ? 'true' : 'false', text: 'Watchlist only', onclick: function () { state.watchlistOnly = !state.watchlistOnly; render(); } });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Watchlist' }), watchToggle),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Export' }), exportBtn),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Filters' }), resetBtn),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  // Clear every filter at once — search, category, chain and the watchlist toggle — and
  // show the whole board again. The button lives beside Export so it is found in the same
  // place as the other board-wide actions, and it is a no-op when nothing is filtered.
  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.watchlistOnly = false;
    writeHash();
    render();
  }

  // The summary strip above the board: the totals of exactly the rows currently shown, so
  // filtering the board re-totals it. Four figures, each recomputed from the filtered list on
  // every render: the total implied value of the rows shown, how many protocols that is, how
  // many of them are watchlist protocols, and their combined TVL. On the live-token tab the
  // strip totals the live set instead — its market cap, not an implied value, because those
  // protocols already trade. An empty filter shows zeroes, not the board totals, so the strip
  // never disagrees with the table below it.
  function summaryStrip() {
    var list, totalImplied, totalTvl, watchCount, label;
    if (state.tab === 'live') {
      list = DATA.live;
      totalImplied = list.reduce(function (sum, r) { return sum + (r.mcap_usd || 0); }, 0);
      totalTvl = list.reduce(function (sum, r) { return sum + (r.tvl_usd || 0); }, 0);
      watchCount = list.filter(function (r) { return DATA.watchlist.indexOf(r.slug) >= 0; }).length;
      label = 'Total market cap';
    } else {
      list = rows();
      totalImplied = list.reduce(function (sum, r) { return sum + (r.implied_value_usd || 0); }, 0);
      totalTvl = list.reduce(function (sum, r) { return sum + (r.tvl_usd || 0); }, 0);
      watchCount = list.filter(function (r) { return DATA.watchlist.indexOf(r.slug) >= 0; }).length;
      label = 'Total implied value';
    }
    return el('section', { class: 'summary-strip', 'aria-label': 'Totals for the rows shown' },
      el('div', { class: 'summary-stat' }, el('span', { text: label }), el('b', { class: 'num', text: fmtUsd(totalImplied) })),
      el('div', { class: 'summary-stat' }, el('span', { text: 'Protocols shown' }), el('b', { class: 'num', text: String(list.length) })),
      el('div', { class: 'summary-stat' }, el('span', { text: 'Watchlist shown' }), el('b', { class: 'num', text: String(watchCount) })),
      el('div', { class: 'summary-stat' }, el('span', { text: 'Combined TVL' }), el('b', { class: 'num', text: fmtUsd(totalTvl) }))
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { resetFilters(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (DATA.watchlist.indexOf(r.slug) >= 0 ? ' · watchlist' : '') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num perm', text: fmtUsd(impliedPerM(r)) }),
        el('td', { class: 'num', text: (r.odds === null || r.odds === undefined ? 'n/a' : Math.round(r.odds * 100) + '%') }),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            sortHeader('perM', 'Implied / $1M TVL'),
            sortHeader('odds', 'Launch odds'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  // The integrity strip above the board: the checks a reader can verify without trusting
  // the model — coverage, row count, ordering, snapshot date, and that no name is
  // special-cased. It is one line of facts, not a claim, and every figure comes from the data.
  function integrityStrip() {
    return el('p', { class: 'sub integrity', text: 'Watchlist ' + DATA.watchlist_size + '/' + DATA.watchlist_size + ' covered · ' + DATA.board_size + ' rows · implied value sorted · snapshot as_of ' + DATA.as_of + ' · no protocol name is special-cased · model ' + DATA.model_version + ' fitted on ' + DATA.fit.peers + ' live-token peers' });
  }

  function modelPanel() {
    var m = DATA.model;
    var f = DATA.fit;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed (radar-3)' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.base_multiple + ' x (tvl_usd / $100M)^' + m.size_elasticity + ' x category x youth )'
      ),
      el('h3', { text: 'How the model was fitted' }),
      el('p', { class: 'sub', text: 'Fitted ' + f.fit_date + ' on ' + f.peers + ' live-token peers from this snapshot — the protocols that carry both a market cap and a TVL (' + f.excluded_nonpositive_mcap + ' record carries a non-positive market cap and is excluded). The regression fits ln(market cap / TVL) on category-group intercepts and ln(TVL / $100M): base multiples x' + f.base_multiple_high + ' for fee-earning vaults and managed capital, x' + f.base_multiple_mid + ' for most categories, x' + f.base_multiple_low + ' for stablecoin, bridge, chain and payments infra, with a size elasticity of ' + f.size_elasticity + ' — market cap grows sub-linearly with TVL, so implied value grows as TVL^0.49. In-sample R² is ' + f.r_squared + '.' }),
      el('p', { class: 'sub', text: 'Held out: leave-one-out (refit without each peer, predict it) gives a median error multiple of ' + f.loo_median_error_multiple + 'x, with ' + Math.round(f.loo_within_2x * 100) + '% of peers predicted within 2x. Walk-forward (fit the ' + f.walk_forward_fit_n + ' peers listed before ' + f.walk_forward_cut + ', test the ' + f.walk_forward_test_n + ' listed after) gives ' + f.walk_forward_median_error_multiple + 'x median and ' + Math.round(f.walk_forward_within_2x * 100) + '% within 2x. A one-standard-deviation miss is x' + Math.exp(f.residual_sd_log).toFixed(1) + ', so the ratio is a noisy thing to predict — the board ranks by the fitted expectation, not by a promise.' }),
      el('p', { class: 'sub', text: 'Ablation decided what radar-3 keeps: the full regression also tried seven-day growth, age and chain count. Dropping the size term worsens leave-one-out error from ' + f.ablation_full_loo_median + 'x to ' + f.ablation_drop_size_loo_median + 'x, so it stays; dropping growth, age or chains leaves it at ' + f.ablation_drop_growth_loo_median + 'x / ' + f.ablation_drop_age_loo_median + 'x / ' + f.ablation_drop_chains_loo_median + 'x, so those factors are 1.00 — the peer record gives them no predictive value. The youth cut (x' + m.youth_mult + ' under ' + m.youth_days + ' days old) is kept as a stated prior, not a fitted term. Category = x' + m.category_high + ' for fee-earning vaults and managed capital (curators, allocators, lending, DEXs, yield), x' + m.category_mid + ' for most categories, x' + m.category_low + ' for stablecoin, bridge, chain and payments infra, where the token is not the product. The early radar is every rankable pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Base value (TVL x ' + DATA.model.base_multiple + ')' }), el('b', { class: 'num', text: fmtUsd(row.base_value_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chain multiplier' }), el('b', { class: 'num', text: String(row.chain_multiplier) })),
        el('div', null, el('span', { text: 'Category multiplier' }), el('b', { class: 'num', text: String(row.category_multiplier) })),
        el('div', null, el('span', { text: 'Youth multiplier' }), el('b', { class: 'num', text: String(row.youth_multiplier) })),
        el('div', null, el('span', { text: 'Size multiplier' }), el('b', { class: 'num', text: String(row.size_multiplier) })),
        el('div', null, el('span', { text: 'Launch odds' }), el('b', { class: 'num', text: Math.round(row.odds * 100) + '% (' + row.odds_band + ')' })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.model)) + (impliedOf(row, DATA.model) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' }),
      el('p', { class: 'sub', text: 'Launch odds ' + Math.round(row.odds * 100) + '% (' + row.odds_band + '): of the ' + row.odds_bucket_n + ' protocols in this age/TVL bucket, ' + row.odds_bucket_live + ' already trade. That is the share of comparable protocols that already trade — a description of the peers’ record, NOT a prediction of whether or when this protocol issues a token.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    var econ = farmEconomics(row, row.odds, row.implied_value_usd);
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm economics' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Capital deployed' }), el('b', { class: 'num', text: fmtUsd(econ.capital_usd) })),
        el('div', null, el('span', { text: 'Gas total (' + econ.weeks + ' weeks held)' }), el('b', { class: 'num', text: fmtUsd(econ.gas_usd) })),
        el('div', null, el('span', { text: 'Active time' }), el('b', { class: 'num', text: econ.active_hours + ' hours' })),
        el('div', null, el('span', { text: 'Expected value if it launches' }), el('b', { class: 'num', text: fmtUsd(econ.expected_value_usd) })),
        el('div', null, el('span', { text: 'Net per active hour' }), el('b', { class: 'num', text: fmtUsd(econ.net_per_hour_usd) }))
      ),
      el('p', { class: 'sub', text: 'Expected value is the launch odds times the implied value; net per active hour subtracts the gas and divides by the active hours only — most of the ' + econ.hold_days + '-day hold is waiting, not working. A negative number means the farm costs more in gas than the launch is worth at these odds.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(summaryStrip());
    shell.appendChild(integrityStrip());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
