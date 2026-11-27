// A token-radar-01 entry (Node 22, standard library only): model radar-3.
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the model in lib/model.ts, writes the ranked board to /output/board.json, and
// copies this repository's dashboard/ and screenshots/ to /output. Last, it writes /output/dossier.json,
// the summary the judge reads, with the vendored make.fun library.
//
// Radar-3 is fitted, not hand-picked: its constants come from an OLS regression on the snapshot's
// 128 live-token peers (ln(market cap / TVL) on category-group intercepts and ln(TVL / $100M),
// R^2 0.18, leave-one-out median error 3.36x, walk-forward 4.29x — see lib/model.ts and the
// dashboard's model panel for the full fit report). Implied value is TVL times the fitted
// group multiple times the fitted size elasticity, with a youth cut for protocols under 90 days
// old; seven-day growth, age and chain count are 1.00, because the peer record gives them no
// predictive value. The early radar applies the watchlist's own wrapped/staked/bridged
// exclusion below the floor, so the board is the 40 watchlist protocols plus every genuine
// early candidate (138 on this snapshot: 178 rows). The dashboard is a static page, no
// framework and no network: dashboard/index.html, dashboard/app.css and dashboard/app.js read
// /output/data.js, which this program writes from the same board.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

// Warn about protocols the snapshot carries with no usable TVL: a zero or missing TVL scores
// an implied value of $1 (the model's floor) and can never rank, so it is almost always a
// data gap in the snapshot rather than a real protocol. The warning names the slugs so the
// run's reader can check them against the source; it never stops the run, because the board
// the gate checks is built from the rows that do score.
const zeroTvl = snapshot.protocols.filter((p) => !Number.isFinite(p.tvl_usd) || p.tvl_usd <= 0);
if (zeroTvl.length > 0) {
  const names = zeroTvl.slice(0, 10).map((p) => p.slug).join(', ');
  process.stderr.write(
    `token radar: warning: ${zeroTvl.length} protocol${zeroTvl.length === 1 ? '' : 's'} in the snapshot ha${zeroTvl.length === 1 ? 's' : 've'} zero or missing TVL and will score the $1 floor: ${names}${zeroTvl.length > 10 ? ` and ${zeroTvl.length - 10} more` : ''}\n`,
  );
}
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

// A short summary on stdout: the board's shape, the five strongest rows and the board's
// total implied value. Kept in one function so the run's last lines stay the same shape
// whatever the snapshot holds: a count line, a wrote line, the top five, and the total.
function printSummary(board: { rank: number; name: string; implied_value_usd: number }[]): void {
  const totalImplied = board.reduce((sum, r) => sum + r.implied_value_usd, 0);
  const topFive = board.slice(0, 5).map((r) => `  #${r.rank} ${r.name}: $${r.implied_value_usd.toLocaleString('en-US')}`);
  const median = board.length > 0 ? board[Math.floor(board.length / 2)]!.implied_value_usd : 0;
  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
      `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n` +
      `token radar: top 5 by implied value:\n${topFive.join('\n')}\n` +
      `token radar: total implied value of the ${board.length}-row board: $${totalImplied.toLocaleString('en-US')} (median row: $${median.toLocaleString('en-US')})\n`,
  );
}

printSummary(board);
