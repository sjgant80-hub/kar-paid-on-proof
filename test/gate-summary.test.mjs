// receipts/mutation-summary.json: the figures every document quotes come from a CI run of the mutation gate, name
// that run and its commit, and are never older than the code they describe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { summarize, freshEntries, mutationJobs, OUT, ORDER } from '../tools/gate-summary.mjs';

const summary = JSON.parse(readFileSync(OUT, 'utf8'));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const history = (() => {
  try { return git('rev-parse', '--is-shallow-repository') === 'false'; } catch { return false; }
})();

test('the summary names its CI run and full commit, and its totals add up', () => {
  assert.match(summary.runId, /^\d+$/);
  assert.equal(summary.run, `https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/${summary.runId}`);
  assert.match(summary.commit, /^[0-9a-f]{40}$/);
  assert.ok(summary.text.startsWith(`CI run ${summary.runId} (commit ${summary.commit.slice(0, 7)}): `));
  const sum = (k) => Object.values(summary.files).reduce((a, f) => a + Number(String(f[k] || '0/0').split('/')[1]), 0);
  assert.equal(summary.mutants, sum('witness') + sum('solidity'));
  assert.equal(summary.killed, summary.mutants);
  assert.equal(summary.baselined, 0);
  assert.equal(summary.clean, true);
  assert.match(summary.text, new RegExp(`${summary.mutants.toLocaleString('en-GB')} mutants, all killed, none baselined`));
  for (const f of ORDER) assert.ok(summary.files[f], `${f} is in the summary`);
});

test('the summary is not older than the last change to contracts/ or sdk/ (skipped on a shallow clone)', { skip: !history && 'shallow clone: no history to compare' }, () => {
  const last = git('log', '-1', '--format=%H', '--', 'contracts', 'sdk');
  let known = true;
  try { git('cat-file', '-e', `${summary.commit}^{commit}`); } catch { known = false; }
  assert.ok(known, `the summary's commit ${summary.commit} is not in this clone: fetch it, or regenerate with node tools/gate-summary.mjs`);
  let ok = true;
  try { git('merge-base', '--is-ancestor', last, summary.commit); } catch { ok = false; }
  assert.ok(ok, `contracts/ or sdk/ changed in ${last.slice(0, 7)}, after the commit the summary cites (${summary.commit.slice(0, 7)}): wait for CI's mutation jobs on the new commit, then run node tools/gate-summary.mjs`);
});

// a small synthetic run: two jobs, the committed (older) copies uploaded beside the fresh receipts
const R = (file, started, w, s, extra = {}) => ({ started, clean: true, baselineReasons: { solidity: [] }, files: [{ file, witness: { total: w[1], killed: w[0], ignored: [] }, ...(s ? { solidity: { total: s[1], killed: s[0] } } : {}), ...extra }] });
const since = '2026-12-08T14:00:00Z';

test('only the receipts written during the run count; the committed copies uploaded beside them are ignored', () => {
  const recs = [R('contracts/FulfilmentGate.sol', '2026-11-19T00:00:00Z', [44, 44], [45, 45]), R('contracts/FulfilmentGate.sol', '2026-12-08T14:20:00Z', [42, 42], [55, 55]), R('sdk/verify.mjs', '2026-12-08T14:21:00Z', [55, 55], null, { fuzz: { a: true } }), null, { nonsense: 1 }];
  const e = freshEntries(recs, since);
  assert.equal(e.get('contracts/FulfilmentGate.sol').entry.witness.total, 42);
  const s = summarize(e, { runId: '7', commit: 'a'.repeat(40), files: ['sdk/verify.mjs', 'contracts/FulfilmentGate.sol'] });
  assert.equal(s.text, 'CI run 7 (commit aaaaaaa): FulfilmentGate 42/42 + 55/55 · verify 55/55 (contracts: witness + Solidity operators). 152 mutants, all killed, none baselined; every fuzzed kernel (1) never throws. CLEAN.');
  assert.equal(s.clean, true);
  assert.deepEqual(Object.keys(s.files), ['contracts/FulfilmentGate.sol', 'sdk/verify.mjs'], 'contracts first, in the quoted order');
  assert.throws(() => summarize(e, { runId: '7', commit: 'a', files: ['sdk/reader.mjs'] }), /no receipt written during run 7 for: sdk\/reader\.mjs/);
});

test('a survivor, a baselined mutant or a throwing kernel is never summarised as CLEAN', () => {
  const s1 = summarize(freshEntries([R('sdk/cost.mjs', '2026-12-08T15:00:00Z', [5, 6], null)], since), { runId: '1', commit: 'b', files: ['sdk/cost.mjs'] });
  assert.equal(s1.clean, false);
  assert.match(s1.text, /6 mutants, 5 killed.*NOT CLEAN\.$/);
  const base = R('contracts/Fallmarket.sol', '2026-12-08T15:00:00Z', [13, 13], [19, 19]);
  base.baselineReasons.solidity = [{ why: 'equivalent' }];
  assert.match(summarize(freshEntries([base], since), { runId: '1', commit: 'b', files: ['contracts/Fallmarket.sol'] }).text, /1 baselined/);
  const thr = summarize(freshEntries([R('sdk/reader.mjs', '2026-12-08T15:00:00Z', [6, 6], null, { fuzz: { readAnswer: false } })], since), { runId: '1', commit: 'b', files: ['sdk/reader.mjs'] });
  assert.equal(thr.clean, false);
  assert.match(thr.text, /a fuzzed kernel THROWS\. NOT CLEAN\./);
});

test('the run\'s mutation jobs are read from its job list, whatever else ran', () => {
  assert.deepEqual(mutationJobs([{ name: 'mutation gate (sdk/verify.mjs)', conclusion: 'success' }, { name: 'docker image builds and runs the spine', conclusion: 'success' }, { name: 'mutation gate (contracts/AgentAccount.sol)', conclusion: 'failure' }]), [{ file: 'sdk/verify.mjs', ok: true }, { file: 'contracts/AgentAccount.sol', ok: false }]);
  assert.deepEqual(mutationJobs(null), []);
});
