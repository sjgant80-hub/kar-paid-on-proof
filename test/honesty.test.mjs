// What the page, the README and the submission promise must hold for the record shown: the guarantee is only as
// wide as the refusals the record holds, the explorer promise names a wrapped refusal as what the explorer shows,
// the re-check replays refusals against the exact bytes the record keeps, and every figure is the record's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { toFunctionSelector, encodeErrorResult, parseAbi } from 'viem';
import {
  runView, guarantee, leadText, explorerShows, explorerPromise, trustedVerifierRisk, workerRefusal, trustRefusal, injCard, curlExpect,
  recheckPlan, refusalDiff, revertHex, gateLine, contractFacts, errOf, whatChanged, units2, parties,
} from '../page/render.mjs';
import { standIn } from '../lib/record-fill.mjs';
import { loadFacts, buildPage, loadPageData } from '../tools/build-page.mjs';

// most tests here take a record that predates the worker check and make its successor with nextRecord(): when the
// committed record already has that check, the newest earlier run kept in runs/ plays the older record, and the
// committed one is checked as it is at the end of this file
const current = JSON.parse(readFileSync('runs/aevum.json', 'utf8'));
const hasWorkerCheck = (t) => t.steps.some((s) => /WorkerNotTrusted/.test(JSON.stringify(s.error || '')));
const earlier = readdirSync('runs').filter((f) => /^aevum-.+\.json$/.test(f)).sort().reverse().map((f) => JSON.parse(readFileSync(`runs/${f}`, 'utf8'))).find((t) => !hasWorkerCheck(t));
const aevum = hasWorkerCheck(current) && earlier ? earlier : current;
const local = JSON.parse(readFileSync('runs/local.json', 'utf8'));
const facts = loadFacts();

// the record as the next run will look: the account re-raises the gate's error unchanged, and a fourth injection,
// an attacker's listing that names the trusted verifier, is refused WorkerNotTrusted
const nextRecord = (t) => {
  const steps = t.steps.map((s) => (s.error && s.error.via ? { ...s, error: { name: s.error.name, args: s.error.args } } : s));
  const i = steps.findIndex((s) => (errOf(s) || {}).name === 'ValidatorNotTrusted');
  const four = { ...steps[i], label: "injection, fourth try: within the cap, take the ATTACKER's listing #3, which names the trusted DocDec verifier", hash: '0x' + 'cd'.repeat(32), block: steps[i].block + 1, error: { name: 'WorkerNotTrusted', args: ['4'] } };
  return { ...t, steps: [...steps.slice(0, i + 1), four, ...steps.slice(i + 1)] };
};
const nextAbi = { ...Object.fromEntries(['AgentAccount', 'FulfilmentGate', 'Fallmarket', 'ValidationRegistry', 'AgentIdentityRegistry'].map((n) => [n, JSON.parse(readFileSync(`artifacts/${n}.json`, 'utf8')).abi])) };
nextAbi.FulfilmentGate = [...nextAbi.FulfilmentGate, { type: 'error', name: 'WorkerNotTrusted', inputs: [{ type: 'uint256', name: 'workerAgentId' }] }];
const nextFacts = contractFacts(nextAbi);
nextFacts.selectors = Object.fromEntries(Object.entries(nextFacts.errors).map(([n, s]) => [n, toFunctionSelector(s)]));

test('the guarantee is as wide as the refusals in the record, never wider', () => {
  const g = guarantee(aevum);
  assert.match(g, /can go only to the escrow gate(?:,| and) only within the agent's cap/);
  assert.equal(/whose validator the owner trusts/.test(g), Boolean(trustRefusal(aevum)));
  assert.doesNotMatch(g, /worker/, 'this record shows no trusted-worker refusal');
  assert.match(guarantee(nextRecord(aevum)), /whose validator and worker the owner trusts/);
  const old = { ...aevum, steps: aevum.steps.filter((s) => !trustRefusal({ steps: [s] })) };
  assert.equal(guarantee(old), 'A payment an attacker plants can go only to the escrow gate, and only within the agent\'s cap.');
  assert.ok(leadText(aevum).endsWith(g));
  for (const t of [aevum, old, nextRecord(aevum)]) assert.doesNotMatch(leadText(t), /blocked by the chain itself|refused by the chain\.$/, 'no unqualified promise');
});

test('the attacker listing that names the trusted verifier is stated under the risks, or shown refused when the record has it', () => {
  const r = trustedVerifierRisk(aevum, facts);
  if (!workerRefusal(aevum)) {
    assert.match(r, facts.workerList ? /predates that check/ : /Not blocked\. A trusted verifier such as DocDec is a public service/);
    assert.match(r, /the attacker is paid/);
  }
  assert.match(trustedVerifierRisk(aevum, { workerList: true }), /The contracts in this repository also check the worker.*the recorded run predates that check/);
  const n = nextRecord(aevum);
  const w = trustedVerifierRisk(n, nextFacts);
  assert.match(w, /Refused on-chain/);
  assert.match(w, /The run's fourth injection/);
  assert.ok(w.includes(workerRefusal(n).hash));
  const v = runView(n, { facts: nextFacts });
  assert.match(v.riskTrusted, /Refused on-chain/);
  assert.match(v.ctoLine, /whose validator and worker the owner trusts/);
  assert.doesNotMatch(v.ctoLine, /keep caps small/i);
  assert.match(v.wallRow, /trusted validators and workers/);
  assert.match(runView(aevum, { facts }).ctoLine, /an attacker's listing that names a trusted validator, so keep caps small/);
});

test('a wrapped refusal is named as the explorer shows it: CallFailed, its bytes starting with the inner selector', () => {
  const wrapped = aevum.steps.filter((s) => s.error && s.error.via);
  for (const s of wrapped) {
    const x = explorerShows(s, facts);
    assert.equal(x.kind, 'wrapped');
    assert.equal(x.selector, s.error.via.args[0].slice(0, 10));
    assert.equal(x.selector, toFunctionSelector(facts.errors[s.error.name]), 'the bytes the record keeps start with that error\'s selector');
    assert.match(x.html, new RegExp(`shows as <code>${s.error.via.name}\\(bytes\\)</code>`));
    assert.ok(x.html.includes(facts.errors[s.error.name]));
  }
  const v = runView(aevum, { facts });
  if (wrapped.length) {
    assert.match(v.heroProof, /for \d of the \d red ones it names the refusal itself/);
    assert.ok(v.heroProof.includes(`explorer: CallFailed(bytes) ${wrapped[0].error.via.args[0].slice(0, 10)}`), 'the hero row says what the explorer shows');
    assert.match(v.timeline, /shows as <code>CallFailed\(bytes\)<\/code>/);
  }
  for (const s of aevum.steps.filter((x) => x.error && !x.error.via)) assert.equal(explorerShows(s, facts).kind, 'direct', s.label);
});

test('a refusal re-raised unchanged: named directly when the called contract declares it, else its selector is given', () => {
  const n = nextRecord(aevum);
  assert.match(explorerPromise(n, { ...nextFacts, errorsOf: { ...nextFacts.errorsOf, AgentAccount: [...nextFacts.errorsOf.AgentAccount, 'ValidatorNotTrusted', 'WorkerNotTrusted'] } }), /^for each red one it names the refusal itself/);
  const raw = explorerShows(workerRefusal(n), nextFacts);
  assert.equal(raw.kind, 'raw');
  assert.equal(raw.selector, toFunctionSelector('WorkerNotTrusted(uint256)'));
  assert.match(raw.explain, /AgentAccount passes the refusal on unchanged but does not declare it, so the explorer may show only the revert bytes/);
  assert.doesNotMatch(explorerPromise(n, nextFacts), /CallFailed/, 'nothing is wrapped in that record');
});

test('the S5 card counts the injected payments and what each asked, from the record', () => {
  const inj = aevum.steps.filter((s) => s.status === 'reverted' && s.step === 'S5');
  const c = injCard(aevum);
  assert.match(c, new RegExp(`(${['', 'once', 'two', 'three', 'four'][inj.length]}|${inj.length}) times|once`));
  if (inj.length === 3) assert.match(c, /three times \(two asking 10,000\.00 tUSD8, one within the cap\)/);
  assert.match(injCard(nextRecord(aevum)), /four times \(two asking 10,000\.00 tUSD8, two within the cap\)/);
  assert.match(runView(aevum, {}).injCard, /the attacker's balance stays 0\.00/);
});

test('the diagram pays what the release moved, not the wallet balance; the attack reads as plain tries', () => {
  const v = runView(aevum, {});
  const rel = aevum.steps.find((s) => s.step === 'S8' && s.status === 'success');
  const ev = rel.events.find((e) => e.name === 'Released');
  assert.equal(v['d-paid'], units2(ev.args.amount));
  if (aevum.final.balances.worker !== units2(ev.args.amount)) assert.notEqual(v['d-paid'], aevum.final.balances.worker);
  assert.match(v.attackStep, /Try 1: the key signs/);
  assert.doesNotMatch(v.attackStep, /Asked to session key|Then asked to within/);
  assert.equal((v.attackStep.match(/The chain refuses it/g) || []).length, aevum.steps.filter((s) => s.status === 'reverted' && s.step === 'S5').length);
  assert.doesNotMatch(v.trustNote, /A third injection told the agent/, 'the attack paragraph tells the tries once');
});

test('the state table says which transaction each row was read after', () => {
  const v = runView(aevum, {});
  for (const st of aevum.states) {
    const s = aevum.steps.find((x) => x.hash === st.hash);
    assert.ok(v.states.includes(`read right after &quot;${s.label.replace(/\s*\(.*$/, '').replace(/'/g, '&#39;')}&quot;`), st.after);
  }
});

test('the hand-check comment holds for any snapshot of the record: value at that block, held before, previous row', () => {
  for (const [i, st] of aevum.states.entries()) {
    const c = curlExpect(aevum, st, 'worker');
    const raw = BigInt(Math.round(Number(st.balances.worker) * 1e6));
    assert.ok(c.includes(`returns 0x${raw.toString(16)} (padded to 32 bytes) = ${raw} base units = ${st.balances.worker} tUSD8`), st.after);
    if (i > 0 && aevum.states[i - 1].balances.worker !== st.balances.worker) assert.match(c, new RegExp(`At block ${aevum.states[i - 1].block}`));
  }
});

test('the re-check replays each refusal: the plan carries the selector, and for a wrapped one the exact inner bytes', () => {
  const plan = recheckPlan(aevum, facts.selectors);
  for (const e of plan.receipts) {
    const s = aevum.steps.find((x) => x.hash === e.hash);
    if (s.status !== 'reverted') { assert.equal(e.revert, null); continue; }
    if (s.error.via) {
      assert.equal(e.revert.selector, toFunctionSelector('CallFailed(bytes)'));
      assert.equal(e.revert.inner, s.error.via.args[0].toLowerCase());
    } else {
      assert.equal(e.revert.selector, facts.selectors[s.error.name]);
      assert.equal(e.revert.inner, null);
    }
  }
  assert.ok(recheckPlan(aevum).receipts.every((e) => e.revert === null), 'without selectors nothing is claimed');
  // the comparison, on real ABI encodings
  const abi = parseAbi(['error CallFailed(bytes reason)', 'error OverCap(uint256 left, uint256 asked)']);
  const w = aevum.steps.find((s) => s.error && s.error.via) || { error: { via: { args: ['0xff1335300000000000000000000000002fbc7ec02460f0de90f4bd6c9086e337fdd8248f'] }, name: 'ValidatorNotTrusted' } };
  const exp = { selector: toFunctionSelector('CallFailed(bytes)'), inner: w.error.via.args[0].toLowerCase(), name: 'ValidatorNotTrusted' };
  const good = encodeErrorResult({ abi, errorName: 'CallFailed', args: [w.error.via.args[0]] });
  assert.equal(refusalDiff(exp, good), '');
  assert.match(refusalDiff(exp, encodeErrorResult({ abi, errorName: 'CallFailed', args: ['0xdeadbeef'] })), /wrapped bytes on replay are not the recorded ValidatorNotTrusted bytes/);
  assert.match(refusalDiff(exp, encodeErrorResult({ abi, errorName: 'OverCap', args: [1n, 2n] })), /reverts with selector 0x[0-9a-f]{8}, not/);
  assert.equal(refusalDiff({ selector: toFunctionSelector('OverCap(uint256,uint256)'), inner: null, name: 'OverCap' }, encodeErrorResult({ abi, errorName: 'OverCap', args: [1n, 2n] })), '');
  assert.match(refusalDiff(exp, '0x'), /no revert data/);
  assert.match(refusalDiff(exp, undefined), /no revert data/);
  assert.match(refusalDiff(null, good), /nothing recorded/);
  assert.equal(revertHex({ data: good }), good);
  assert.equal(revertHex({ data: { data: good } }), good);
  assert.equal(revertHex({ message: `execution reverted: ${good}` }), good);
  assert.equal(revertHex(null), null);
});

test('the mutation line names its run and commit, and says plainly whether it tested the deployed contracts', () => {
  const g = { text: 'CI run 1 (commit abcdef0): x.', run: 'https://github.com/o/r/actions/runs/1', commit: 'abcdef0123', recordCommit: aevum.commit, contractsMatchRecord: true };
  assert.match(gateLine(g, aevum), /The contracts it tested are the ones the recorded run deployed: contracts\/ is unchanged from commit/);
  assert.match(gateLine({ ...g, contractsMatchRecord: false }, aevum), /The contracts changed between the recorded run/);
  assert.match(gateLine({ ...g, recordCommit: 'something else' }, aevum), /does not say whether they deployed the same contracts/);
  assert.match(gateLine({ ...g, commit: aevum.commit }, aevum), /It tested the commit the recorded run was deployed from/);
  assert.equal(gateLine(null, aevum), '');
});

test('the page, built, carries the data-driven lead and description, and no unqualified promise', () => {
  const html = buildPage(loadPageData());
  const trail = loadPageData().trail;
  const lead = leadText(trail).replace(/'/g, '&#39;');
  assert.ok(html.includes(`<p class="lead">${lead}</p>`));
  assert.ok(html.includes(`<meta name="description" content="Kar Paid-on-Proof: an AI agent hires another agent`));
  const body = html.slice(0, html.indexOf('<script type="module">'));
  assert.doesNotMatch(body, /blocked by the chain itself|without a new way to lose money|claims are sealed before runs|claims committed before the results/);
  assert.doesNotMatch(body, /signed and attributable, but it is not re-run on-chain; only the verbatim rule is\. The on-question rule/, 'the limits box says the keyword rule once');
});

test('whatChanged names the refusals a newer run adds', () => {
  assert.match(whatChanged(aevum, nextRecord(aevum)), /WorkerNotTrusted \(an attacker listing naming the trusted verifier\)/);
  assert.equal(whatChanged(aevum, aevum), 'The run above replaced it after the contracts changed.');
});

test('an attacker identity in the record gets its own column and role row; older records keep five columns', () => {
  assert.equal(parties(aevum).length, aevum.roles.attackerAgent ? 6 : 5);
  const t = { ...aevum, roles: { ...aevum.roles, attackerAgent: '0x' + '44'.repeat(20) }, states: aevum.states.map((st) => ({ ...st, balances: { ...st.balances, attackerAgent: '0.00' } })) };
  const v = runView(t, {});
  assert.match(v.states, /Attacker identity/);
  assert.match(v.roles, /Attacker identity/);
  assert.equal(recheckPlan(t).balances.length, t.states.length * 6);
});

// ── what the explorer was seen to show (tools/explorer-decodes.mjs) ───────────────────────────────────────────────
test('a refusal the explorer was seen to name is named directly, with the day it was read; a different name is said', () => {
  const s = current.steps.find((x) => x.status === 'reverted');
  const name = (s.error || {}).name;
  const f = { ...facts, explorer: { [s.hash.toLowerCase()]: name }, explorerAt: '2026-12-08T15:48:10.490Z' };
  assert.deepEqual([explorerShows(s, f).kind, explorerShows(s, f).measured], ['direct', true]);
  const other = explorerShows(s, { ...f, explorer: { [s.hash.toLowerCase()]: 'CallFailed' } });
  assert.equal(other.kind, 'raw');
  assert.match(other.html, /the explorer shows it as <code>CallFailed<\/code>, read from its own API/);
  const all = Object.fromEntries(current.steps.filter((x) => x.status === 'reverted').map((x) => [x.hash.toLowerCase(), (x.error || {}).name]));
  assert.match(explorerPromise(current, { ...facts, explorer: all, explorerAt: '2026-12-08T15:48:10.490Z' }), /for each red one it names the refusal itself \(the contract's error and its arguments\) \(read from the explorer's own API on 2026-12-08\)/);
  assert.doesNotMatch(explorerPromise(current, { ...facts, explorer: {}, explorerAt: undefined }), /read from the explorer's own API/, 'no measurement, no claim of one');
});

test('the committed record, as it is: every refusal it holds is on the page, and the worker check is shown refused when the record has it', () => {
  const v = runView(current, { facts: loadFacts() });
  for (const s of current.steps.filter((x) => x.status === 'reverted')) assert.ok(v.heroProof.includes(s.hash), s.label);
  if (hasWorkerCheck(current)) { const r = trustedVerifierRisk(current, loadFacts()); assert.ok(r.includes('Refused on-chain') && r.includes('<code>WorkerNotTrusted</code>'), r); }
});

test('explorer-decodes reads the error name from the explorer\'s decoded revert reason, and never throws', async () => {
  const { nameOf, decodes } = await import('../tools/explorer-decodes.mjs');
  assert.equal(nameOf({ method_call: 'WorkerNotTrusted(uint256 workerAgentId)' }), 'WorkerNotTrusted');
  assert.equal(nameOf({ method_call: 'SessionNotActive()' }), 'SessionNotActive');
  for (const bad of [null, undefined, {}, { method_call: 42 }, { method_call: '(x)' }, 'text', { raw: '0xff' }]) assert.equal(nameOf(bad), null, JSON.stringify(bad));
  const t = { explorer: 'https://x.test', steps: [{ status: 'reverted', hash: '0xAB' }, { status: 'success', hash: '0xcd' }, { status: 'reverted', hash: '0xEF' }] };
  const seen = [];
  const d = await decodes(t, async (u) => { seen.push(u); if (u.endsWith('0xEF')) throw new Error('down'); return { revert_reason: { method_call: 'OverCap(uint256 a, uint256 b)' } }; });
  assert.deepEqual(d, { '0xab': 'OverCap', '0xef': null });
  assert.deepEqual(seen, ['https://x.test/api/v2/transactions/0xAB', 'https://x.test/api/v2/transactions/0xEF']);
});

test('the final walk\'s truths stay on the page: the stranding limit, where the principal\'s first balance came from, every earlier run', () => {
  const v = runView(current, { facts: loadFacts(), history: loadPageData().history });
  assert.match(v.faqStolen, /send what is left of its cap straight to the gate outside any job: nobody is paid, but those tokens are stuck there for good/);
  assert.match(v.faqStolen, /Trust in a worker is trust in its ERC-8004 identity/);
  assert.doesNotMatch(v.final, /nothing stranded/, 'the gate holding 0.00 after the run is a reading, not a guarantee');
  if (hasWorkerCheck(current)) assert.match(guarantee(current), /and the only job it can open is one whose validator and worker the owner trusts/);
  const rec = [{ account: '0x' + '11'.repeat(20), amount: '1.00', hash: '0x' + 'aa'.repeat(32), ok: true, action: 'recovered' }];
  assert.match(runView(current, { facts: { ...loadFacts(), recovery: rec } }).recoveryNote, /Before this run the owner moved the tUSD8 left in the earlier runs' agent accounts back to the principal \(1\.00 from/);
  assert.equal(runView(current, { facts: { ...loadFacts(), recovery: [] } }).recoveryNote, '', 'no recovery, no note');
  const archived = readdirSync('runs').filter((f) => /^aevum-.+\.json$/.test(f)).length;
  assert.equal(loadPageData().history.filter((h) => h.network === 'aevum' && h.started !== current.started).length, archived, 'every archived run, the timestamped one too, is in the history');
});
