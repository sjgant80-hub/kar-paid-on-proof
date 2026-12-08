#!/usr/bin/env node
// gate-summary.mjs — receipts/mutation-summary.json from the mutation receipts GitHub's runner uploaded, so every
// figure the page, docs/SUBMISSION.md, CLAIMS.md (P11) and README.md quote names the CI run and the commit it tested.
// One command, after CI's mutation jobs have finished on the commit you want cited:
//
//   node tools/gate-summary.mjs              the newest run of the gate workflow whose mutation jobs all passed
//   node tools/gate-summary.mjs <run id>     that run (its mutation jobs must all have passed)
//
// It needs the GitHub CLI (gh), signed in, with read access to the repository. It downloads the run's receipts into
// out/ (git-ignored), keeps the receipt each job wrote during that run (the uploads also carry the committed copies,
// which are older), checks one fresh receipt exists for every gated file the run tested, writes the summary, and then
// rebuilds the page and every document that quotes it (node tools/build-page.mjs). Nothing is typed by hand.
// test/gate-summary.test.mjs fails when the summary's commit is older than the last change to contracts/ or sdk/.
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_SLUG = 'sjgant80-hub/kar-paid-on-proof';
export const OUT = 'receipts/mutation-summary.json';
// the order the figures are quoted in: contracts first, then the kernels and the client
export const ORDER = ['contracts/FulfilmentGate.sol', 'contracts/AgentAccount.sol', 'contracts/AgentIdentityRegistry.sol', 'contracts/ValidationRegistry.sol', 'contracts/Fallmarket.sol', 'sdk/verify.mjs', 'sdk/reader.mjs', 'sdk/policy.mjs', 'sdk/cost.mjs', 'sdk/decode.mjs', 'sdk/client.mjs'];

const short = (f) => f.split('/').pop().replace(/\.(sol|mjs)$/, '');
const frac = (x) => `${x.killed}/${x.total}`;

// the mutation jobs of a run, from `gh run view --json jobs`: [{ file, ok }]
export function mutationJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).map((j) => ({ m: /^mutation gate \((.+)\)$/.exec(String(j && j.name)), ok: j && j.conclusion === 'success' })).filter((x) => x.m).map((x) => ({ file: x.m[1], ok: x.ok }));
}

// receipts (parsed JSON, any order, committed copies included) → for each file, the newest entry written at or after
// the run started. A file with no such entry is missing: the run did not produce it.
export function freshEntries(receipts, since) {
  const best = new Map();
  for (const r of receipts) {
    if (!r || !Array.isArray(r.files) || !(String(r.started) >= String(since))) continue;
    for (const e of r.files) {
      const prev = best.get(e.file);
      if (!prev || String(r.started) > String(prev.started)) best.set(e.file, { started: r.started, entry: e, receiptClean: r.clean === true, baselined: ((r.baselineReasons || {}).solidity || []).length });
    }
  }
  return best;
}

// the summary for a run: fresh entries for exactly the files its mutation jobs tested
export function summarize(entries, { runId, commit, files }) {
  const want = [...files].sort((a, b) => (ORDER.indexOf(a) < 0 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) < 0 ? 99 : ORDER.indexOf(b)));
  const missing = want.filter((f) => !entries.has(f));
  if (missing.length) throw new Error(`no receipt written during run ${runId} for: ${missing.join(', ')}`);
  let killed = 0, total = 0, baselined = 0, clean = true, fuzzOk = true, fuzzed = 0;
  const out = {};
  const parts = [];
  for (const f of want) {
    const { entry: e, receiptClean, baselined: b } = entries.get(f);
    const w = e.witness || { killed: 0, total: 0, ignored: [] };
    const s = e.solidity || null;
    killed += w.killed + (s ? s.killed : 0);
    total += w.total + (s ? s.total : 0);
    baselined += b + (Array.isArray(w.ignored) ? w.ignored.length : 0);
    clean = clean && receiptClean && w.killed === w.total && (!s || s.killed === s.total);
    const row = { witness: frac(w) };
    if (s) row.solidity = frac(s);
    if (e.fuzz) {
      fuzzed++;
      const all = Object.values(e.fuzz).every((v) => v === true);
      fuzzOk = fuzzOk && all;
      row.fuzz = all ? 'never throws' : 'THROWS';
    }
    out[f] = row;
    parts.push(`${short(f)} ${frac(w)}${s ? ` + ${frac(s)}` : ''}`);
  }
  clean = clean && fuzzOk && killed === total;
  const c7 = String(commit).slice(0, 7);
  const text = `CI run ${runId} (commit ${c7}): ${parts.join(' · ')} (contracts: witness + Solidity operators). ${int(total)} mutants, ${killed === total ? 'all killed' : `${int(killed)} killed`}, ${baselined ? `${baselined} baselined` : 'none baselined'}; ${fuzzOk ? `every fuzzed kernel (${fuzzed}) never throws` : 'a fuzzed kernel THROWS'}. ${clean ? 'CLEAN' : 'NOT CLEAN'}.`;
  return { text, clean, run: `https://github.com/${REPO_SLUG}/actions/runs/${runId}`, runId: String(runId), commit: String(commit), mutants: total, killed, baselined, files: out };
}
const int = (n) => Number(n).toLocaleString('en-GB');

// every mutation-*.json under a directory tree (the downloaded artifacts), parsed
export function readReceipts(dir) {
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/^mutation-.*\.json$/.test(f) && f !== 'mutation-summary.json') {
        try { out.push(JSON.parse(readFileSync(p, 'utf8'))); } catch { /* not a receipt */ }
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

// true when contracts/ is identical at the two commits, false when it differs, null when git cannot tell
export function sameContracts(a, b) {
  try {
    execFileSync('git', ['diff', '--quiet', a, b, '--', 'contracts'], { stdio: 'ignore' });
    return true;
  } catch (e) {
    return e && e.status === 1 ? false : null;
  }
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

// the run to cite: the one named, or the newest completed gate run whose mutation jobs all passed
export function pickRun(id) {
  const ids = id ? [id] : JSON.parse(gh('run', 'list', '-R', REPO_SLUG, '--workflow', 'gate', '-L', '20', '--json', 'databaseId,status')).filter((r) => r.status === 'completed').map((r) => String(r.databaseId));
  for (const rid of ids) {
    const v = JSON.parse(gh('run', 'view', rid, '-R', REPO_SLUG, '--json', 'databaseId,headSha,createdAt,status,jobs'));
    const jobs = mutationJobs(v.jobs);
    if (v.status === 'completed' && jobs.length && jobs.every((j) => j.ok)) return { runId: String(v.databaseId), commit: v.headSha, createdAt: v.createdAt, files: jobs.map((j) => j.file) };
    if (id) throw new Error(`run ${rid}: its mutation jobs did not all pass (${jobs.filter((j) => !j.ok).map((j) => j.file).join(', ') || 'none found'})`);
  }
  throw new Error('no completed gate run whose mutation jobs all passed among the last 20');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const run = pickRun(process.argv[2]);
  const dir = `out/ci-${run.runId}`;
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  gh('run', 'download', run.runId, '-R', REPO_SLUG, '-D', dir);
  const s = summarize(freshEntries(readReceipts(dir), run.createdAt), run);
  // whether the contracts it tested are the ones the recorded testnet run deployed (read from git, here, once)
  const rec = existsSync('runs/aevum.json') ? JSON.parse(readFileSync('runs/aevum.json', 'utf8')).commit : null;
  if (rec) Object.assign(s, { recordCommit: rec, contractsMatchRecord: sameContracts(rec, s.commit) });
  writeFileSync(OUT, JSON.stringify(s, null, 1) + '\n');
  console.log(s.text);
  const { writeAll } = await import('./build-page.mjs');
  for (const line of await writeAll()) console.log(line);
}
