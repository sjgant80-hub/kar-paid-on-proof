import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { runView, verifyView, wallView, screenView, costView, claimsText, esc, DEPLOY_ORDER } from '../page/render.mjs';
import { staffTime } from '../sdk/cost.mjs';
import { standIn } from '../lib/record-fill.mjs';

const local = JSON.parse(readFileSync('runs/local.json', 'utf8'));
const job = JSON.parse(readFileSync('fixtures/job.json', 'utf8'));
const dry = {
  block: '3580561', deployGas: '6492844', gasPriceWei: '1000000000', deployCostTQDAY: '0.006492844', deployer: '0x622bfb7Ff057cE06DC50f38715d8Dd8291cdfCfa', deployerNonce: 0,
  rows: DEPLOY_ORDER.map((n, i) => ({ contract: n, gas: String(100000 + i), runtimeBytes: 1000 + i })),
  predicted: Object.fromEntries(DEPLOY_ORDER.map((n, i) => [n, '0x' + String(i + 1).padStart(40, '0')])),
};

test('the local run renders as local: pending Aevum panel, no explorer links, every hash shown', () => {
  const v = runView(local, { dryrun: dry });
  assert.match(v.badges, /SIMULATED local run · the testnet run is pending/);
  assert.match(v.badges, /40 transactions/);
  assert.match(v.badges, /6 refused on-chain/);
  assert.match(v.badges, /42\/42 checks/);
  assert.match(v.aevum, /pill warn">pending/);
  assert.match(v.aevum, /block 3580561/);
  assert.match(v.aevum, /6,492,844/);
  assert.doesNotMatch(v.timeline + v.contracts, /explorer-test\.qday\.info\/tx/);
  for (const s of local.steps) assert.ok(v.timeline.includes(s.hash.slice(0, 10)), s.label);
  assert.equal((v.timeline.match(/pill bad">refused/g) || []).length, 6);
});

test('the contracts table carries size, simulated gas, local address and the labelled Aevum prediction', () => {
  const v = runView(local, { dryrun: dry });
  assert.match(v.contracts, /predicted, not deployed yet/);
  for (const [i, n] of DEPLOY_ORDER.entries()) {
    assert.ok(v.contracts.includes(`<td>${n}</td><td class="num">${(1000 + i).toLocaleString('en-GB')}</td>`), n);
    assert.ok(v.contracts.includes(dry.predicted[n]), n + ' prediction');
    assert.ok(v.contracts.includes(local.contracts[n]), n + ' local address');
  }
  assert.match(v.contracts, /MockUSD8 \(local stand-in for tUSD8\)/);
});

test('without a dry run receipt nothing is invented: no prediction column, no simulated gas', () => {
  const v = runView(local, {});
  assert.doesNotMatch(v.contracts, /predicted/);
  assert.doesNotMatch(v.aevum, /simulated/);
  assert.doesNotMatch(v.cgas, /simulated/);
});

test('an Aevum run renders as recorded, with an explorer link for every hash and no prediction column', () => {
  const a = standIn(local);
  const v = runView(a, { dryrun: dry, verify: { matched: 32, total: 32, mismatches: [], predicted: { matched: 5, total: 5, misses: [] } } });
  assert.match(v.aevum, /pill ok">recorded/);
  assert.match(v.aevum, /32 of 32 hashes checked against Aevum&#39;s own receipts/);
  assert.doesNotMatch(v.aevum, /predicted/, 'the prediction line is gone: nobody outside can check it');
  assert.match(v.aevum, /<b>From<\/b> is only who paid the gas/);
  for (const s of a.steps) assert.ok(v.timeline.includes(`https://explorer-test.qday.info/tx/${s.hash}`), s.label);
  assert.doesNotMatch(v.contracts, /predicted/);
  assert.match(v.contracts, /tUSD8 \(QDay's test dollar\)/);
  assert.match(v.badges, /QDay Aevum testnet · chain 44005/);
  assert.match(v.boardTail, /running on QDay Aevum testnet/);
});

test('the verifier view: the paid answer passes, one changed word fails, unreadable claims refuse', () => {
  const p = local.deliverables.job1;
  assert.equal(verifyView(p.question, job.sources, p.answer, claimsText(p.claims)).cls, 'PASS');
  const bad = verifyView(p.question, job.sources, p.answer.replace('owner', 'banana'), claimsText(p.claims));
  assert.equal(bad.cls, 'FAIL');
  assert.match(bad.why, /The cited bytes actually say/);
  assert.notEqual(verifyView(p.question, job.sources, p.answer, '{not json').cls, 'PASS');
  assert.match(verifyView(p.question, job.sources, p.answer, claimsText(p.claims)).srcs, /<mark>/);
});

test('the wall view refuses exactly as the account does', () => {
  const gate = local.contracts.FulfilmentGate;
  assert.match(wallView({ to: 'bad', amount: '10000', spent: '1', revoked: false }, gate).text, /RecipientNotAllowed/);
  assert.match(wallView({ to: 'gate', amount: '10000', spent: '1', revoked: false }, gate).text, /OverCap/);
  assert.match(wallView({ to: 'token', amount: '1', spent: '0', revoked: false }, gate).text, /TokenCallForbidden/);
  assert.match(wallView({ to: 'gate', amount: '1', spent: '0', revoked: true }, gate).text, /SessionNotActive/);
  assert.equal(wallView({ to: 'gate', amount: '1', spent: '0', revoked: false }, gate).cls, 'PASS');
});

test('the screen view flags the fixture injection and passes plain text', () => {
  assert.equal(screenView(job.injection).cls, 'FAIL');
  assert.equal(screenView('The agentURI resolves to the registration file.').cls, 'PASS');
});

test('the cost view is the gated kernel, formatted; bad input shows a dash, not a number', () => {
  const r = staffTime({ jobsPerMonth: '2000', minutesPerCheck: '4', hourlyRate: '12.71' });
  const c = costView({ jobs: '2000', minutes: '4', rate: '12.71' });
  assert.equal(c.kpi, '£' + r.perYear.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  assert.match(c.text, /hours a month/);
  assert.equal(costView({ jobs: '-1', minutes: '4', rate: '' }).kpi, '—');
});

test('the hero is the testnet proof: pending says so plainly; recorded links the key transactions', () => {
  const p = runView(local, { dryrun: dry });
  assert.match(p.heroProof, /pill warn">pending/);
  assert.match(p.heroProof, /The testnet proof: not recorded yet/);
  assert.match(p.heroProof, /SIMULATED/);
  assert.match(p.runTitle, /SIMULATED/);
  assert.doesNotMatch(p.heroProof, /explorer-test\.qday\.info\/tx/);
  const a = standIn(local);
  const r = runView(a, { dryrun: dry, verify: { matched: 32, total: 32, mismatches: [] } });
  assert.match(r.heroProof, /on QDay Aevum testnet/);
  assert.doesNotMatch(r.heroProof + r.runTitle, /SIMULATED/);
  for (const name of ['RecipientNotAllowed', 'OverCap', 'NotValidated', 'SessionNotActive']) {
    const s = a.steps.find((x) => x.error?.name === name);
    assert.ok(r.heroProof.includes(`https://explorer-test.qday.info/tx/${s.hash}`), name);
  }
  assert.ok(r.heroProof.includes(a.steps.find((s) => s.step === 'S8').hash), 'release');
});

test('state changes: one row per snapshot, with block and every party; old runs say they have none', () => {
  const states = [
    { after: 'before', step: 'S0', block: 9, hash: local.steps[0].hash, balances: { principal: '10.00', agentAccount: '0.00', gate: '0.00', worker: '0.00', attacker: '0.00' } },
    { after: 'escrowed', step: 'S4', block: 17, hash: local.steps[16].hash, balances: { principal: '8.00', agentAccount: '1.00', gate: '1.00', worker: '0.00', attacker: '0.00' } },
  ];
  const v = runView({ ...local, states }, { dryrun: dry });
  assert.equal((v.states.match(/<tr>/g) || []).length, 3);
  assert.match(v.states, /escrowed/);
  assert.match(v.states, /<td class="num" data-bal="1:agentAccount">1\.00<\/td><td class="num" data-bal="1:gate">1\.00<\/td>/);
  assert.match(runView({ ...standIn(local), states }, {}).states, /explorer-test\.qday\.info\/block\/17/);
  assert.match(runView({ ...local, states: undefined }, {}).states, /predates the balance snapshots/);
});

test('gas per step adds up to the whole run, priced as charged on Aevum or at the dry-run price, labelled', () => {
  const v = runView(local, { dryrun: dry });
  const total = local.steps.reduce((a, s) => a + Number(s.gasUsed), 0);
  assert.ok(v.gasSteps.includes(`<b>${total.toLocaleString('en-GB')}</b>`));
  assert.ok(v.gasSteps.includes(`<b>${((total * 1e9) / 1e18).toFixed(6)}</b>`));
  assert.match(v.gasNote, /SIMULATED/);
  const a = standIn(local);
  a.steps = a.steps.map((s) => ({ ...s, gasPrice: '1200000000' }));
  const r = runView(a, { dryrun: dry });
  assert.match(r.gasSteps, /as charged/);
  assert.ok(r.gasSteps.includes(`<b>${((total * 1.2e9) / 1e18).toFixed(6)}</b>`));
  assert.doesNotMatch(r.gasNote, /SIMULATED/);
});

test('the comparison carries per-unit numbers from the run and the calculator defaults', () => {
  const v = runView(local, { dryrun: dry, cost: { minutes: '4', rate: '12.71' } });
  assert.match(v.compare, /4 minutes a deliverable = £0\.85 at £12\.71 an hour/);
  assert.match(v.compare, /gas for one paid job end to end/);
  assert.match(v.compare, /0\.00 paid across 4 attempts \(the largest asked 10,000\.00, one within the cap through a self-validated listing, one within the cap through an attacker listing naming the trusted verifier\); 4 reverted transactions/);
  assert.match(v.kpis, /4 tries, all refused; the largest asked 10,000\.00, two within the cap/);
  const old = standIn(local);
  old.steps = old.steps.filter((s) => !/ValidatorNotTrusted|WorkerNotTrusted/.test(JSON.stringify(s.error || '')));
  assert.doesNotMatch(runView(old, { dryrun: dry }).compare, /within the cap/, 'a record without the trust refusal claims no within-cap refusal');
  assert.match(v.compare, /40 public transactions/);
});

test('the explorer note says what the verifier attempt did, and only after an Aevum run', () => {
  assert.match(runView(local, {}).explorerNote, /The testnet run tries the explorer's contract verifier/);
  assert.doesNotMatch(runView(local, {}).explorerNote, /eth_getCode/, 'no recompile-and-compare claim that fails on immutables');
  const a = standIn(local);
  const ok = runView(a, { verify: { matched: 32, total: 32, mismatches: [], explorer: { results: [{ contract: 'FulfilmentGate', ok: true, url: 'https://explorer-test.qday.info/address/0x1?tab=contract' }, { contract: 'Fallmarket', ok: false, detail: 'HTTP 500' }] } } });
  assert.match(ok.explorerNote, /Source verified on explorer-test\.qday\.info for <a/);
  assert.match(ok.explorerNote, /not for Fallmarket \(HTTP 500\)/);
  const no = runView(a, { verify: { matched: 32, total: 32, mismatches: [], explorer: { results: [{ contract: 'FulfilmentGate', ok: false, detail: 'HTTP 404' }] } } });
  assert.match(no.explorerNote, /did not verify the source \(HTTP 404\)/);
});

test('esc escapes every HTML-significant character', () => {
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

// ── what the judges asked for ────────────────────────────────────────────────
import { docdecBoard, contractFacts, calldataNote, trustNote, recheckPlan, receiptDiffs, balanceDiff, balanceOfData, refusalReason, rolesView, tokenAmount, units2, human6, errOf, parties } from '../page/render.mjs';
const aevum = JSON.parse(readFileSync('runs/aevum.json', 'utf8'));
const art = (n) => JSON.parse(readFileSync(`artifacts/${n}.json`, 'utf8')).abi;
// a record as the next run will look: a third injection refused by the trusted-validator check
const withTrust = (t) => {
  const i = t.steps.findIndex((s) => s.error?.name === 'OverCap');
  const extra = { ...t.steps[i], label: "injection, third try: take the attacker's own listing", hash: '0x' + 'ab'.repeat(32), block: t.steps[i].block + 1, error: { name: 'CallFailed', args: ['0x00'], inner: { name: 'ValidatorNotTrusted', args: ['0xBAD000000000000000000000000000000000BaD0'] } } };
  return { ...t, steps: [...t.steps.slice(0, i + 1), extra, ...t.steps.slice(i + 1)] };
};

test('the hero lists every refusal in the record, whatever the run holds, with block numbers that cannot wrap', () => {
  const v = runView(aevum, {});
  for (const s of aevum.steps.filter((x) => x.status === 'reverted')) assert.ok(v.heroProof.includes(`${aevum.explorer}/tx/${s.hash}`), s.label);
  assert.match(v.heroProof, /<td class="meta blk">block /);
  assert.match(v.heroProof, /<div class="scroll"><table class="keytx">/);
  assert.match(v.heroProof, /names the refusal itself/);
  assert.match(v.heroProof, /id="recheckBtn" type="button" hidden/, 'the re-check button stays hidden until the script can run it');
  assert.ok(v.heroProof.indexOf('id="recheckBtn"') < v.heroProof.indexOf('class="keytx"'), 'the re-check button sits above the proof table, near the top on a phone');
  const t = runView(withTrust(aevum), {});
  assert.match(t.heroProof, /Injection refused: a self-validated listing/);
  assert.match(t.heroProof, /pill bad">ValidatorNotTrusted/);
  assert.equal((t.heroProof.match(/pill bad">/g) || []).length, aevum.steps.filter((x) => x.status === 'reverted').length + 1);
});

test('OverCap is shown in tUSD8 beside the raw units', () => {
  const s = aevum.steps.find((x) => x.error?.name === 'OverCap');
  assert.equal(refusalReason(s), `OverCap: ${human6(s.error.args[0])} tUSD8 left on the cap, ${human6(s.error.args[1])} asked (raw ${s.error.args[0]}, ${s.error.args[1]})`);
  assert.match(runView(aevum, {}).timeline, /OverCap: 1\.00 tUSD8 left on the cap, 10,000\.00 asked \(raw 1000000, 10000000000\)/);
  assert.equal(units2('1000000'), '1.00');
  assert.equal(human6('10000000000'), '10,000.00');
});

test('every role is listed with its explorer link; the balance headers open each address\'s token transfers', () => {
  const r = rolesView(aevum, aevum.explorer);
  for (const k of ['principal', 'worker', 'validator', 'session', 'attacker']) assert.ok(r.includes(`${aevum.explorer}/address/${aevum.roles[k]}`), k);
  const v = runView(aevum, {});
  assert.equal(v.roles, r);
  for (const a of [aevum.roles.principal, aevum.contracts.AgentAccount, aevum.contracts.FulfilmentGate, aevum.roles.worker, aevum.roles.attacker]) assert.ok(v.states.includes(`${aevum.explorer}/address/${a}?tab=token_transfer`), a);
});

test('the curl line re-reads a real recorded balance, and says the exact value the chain returns there, and why', () => {
  const v = runView(aevum, {});
  const i = aevum.states.findIndex((x) => x.step === 'S8');
  const st = aevum.states[i];
  const hex = (x) => '0x' + BigInt(Math.round(Number(x) * 1e6)).toString(16);
  assert.ok(v.curlLine.includes(balanceOfData(aevum.roles.worker)));
  assert.ok(v.curlLine.includes('0x' + st.block.toString(16)));
  assert.ok(v.curlLine.includes(`the chain returns ${hex(st.balances.worker)} (padded to 32 bytes)`), 'the value at that block, from the record');
  assert.ok(v.curlLine.includes(`= ${st.balances.worker} tUSD8`));
  assert.doesNotMatch(v.curlLine, /so 0xf4240 = 1\.00$/m, 'no hard-coded expectation');
  const w0 = Number(aevum.states[0].balances.worker);
  if (w0 > 0) assert.match(v.curlLine, new RegExp(`already held ${w0.toFixed(2)} before this run`));
  const prev = aevum.states[i - 1];
  if (prev.balances.worker !== st.balances.worker) assert.ok(v.curlLine.includes(`At block ${prev.block}`) && v.curlLine.includes(`returns ${hex(prev.balances.worker)} = ${prev.balances.worker}`));
  // a fresh wallet: no "held before" line, and the value is what the record says
  const fresh = JSON.parse(JSON.stringify(standIn(local)));
  const fv = runView(fresh, {});
  const fs8 = fresh.states.find((x) => x.step === 'S8');
  assert.ok(fv.curlLine.includes(`the chain returns ${hex(fs8.balances.worker)}`));
  assert.doesNotMatch(fv.curlLine, /already held/);
  assert.match(runView(local, {}).curlLine, /not recorded yet/);
});

test('an earlier run is shown as history, superseded, with its explorer link; the same run is never shown twice', () => {
  const old = { ...aevum, started: '2026-12-01T10:00:00.000Z', commit: 'abcdef0123', contracts: { ...aevum.contracts, FulfilmentGate: '0x' + '12'.repeat(20) } };
  const v = runView(aevum, { history: [old] });
  assert.match(v.history, /earlier run, superseded/);
  assert.match(v.history, /1 Dec 2026/);
  assert.doesNotMatch(v.history, /runs\/aevum-/, 'no file link when the record does not say where it is kept');
  const kept = runView(aevum, { history: [{ ...old, file: 'aevum-2026-12-01.json', steps: old.steps.filter((s) => (s.error || {}).name !== 'ValidatorNotTrusted' && !(s.error || {}).via) }] }).history;
  assert.ok(kept.includes('https://github.com/sjgant80-hub/kar-paid-on-proof/blob/main/runs/aevum-2026-12-01.json'), 'the kept record is linked');
  assert.match(kept, /<code>node tools\/verify-run\.mjs runs\/aevum-2026-12-01\.json<\/code>/);
  if (aevum.steps.some((s) => (errOf(s) || {}).name === 'ValidatorNotTrusted')) assert.match(kept, /adds a refusal the earlier run did not have: ValidatorNotTrusted \(a self-validated listing\)/);
  assert.ok(v.history.includes(`${aevum.explorer}/address/0x${'12'.repeat(20)}`));
  assert.equal(runView(aevum, { history: [aevum] }).history, '');
  assert.equal(runView(aevum, {}).history, '');
});

test('the calldata caveat and the trust note read true for whichever record and contracts are shown', () => {
  const now = contractFacts({ AgentAccount: art('AgentAccount'), FulfilmentGate: art('FulfilmentGate'), Fallmarket: art('Fallmarket') });
  const newAbi = { AgentAccount: [{ type: 'error', name: 'ValidatorNotTrusted', inputs: [] }], FulfilmentGate: [{ type: 'function', name: 'release', inputs: [{ type: 'uint256' }, { type: 'bytes[]' }, { type: 'bytes32[]' }, { type: 'bytes' }, { type: 'tuple[]', components: [{ type: 'uint32' }] }] }] };
  const next = contractFacts(newAbi);
  assert.equal(next.trustList, true);
  assert.equal(next.citedOnly, true);
  assert.equal(next.workerList, false);
  assert.equal(next.errors.ValidatorNotTrusted, 'ValidatorNotTrusted()');
  assert.equal(typeof now.trustList, 'boolean');
  const none = contractFacts({});
  assert.deepEqual([none.trustList, none.workerList, none.citedOnly], [false, false, false]);
  // the first testnet run (8 Dec, on the earlier contracts), kept in runs/aevum-2026-12-08.json, is the old record
  const first = JSON.parse(readFileSync(existsSync('runs/aevum-2026-12-08.json') ? 'runs/aevum-2026-12-08.json' : 'runs/aevum.json', 'utf8'));
  // old contracts: every committed document goes on-chain
  assert.match(calldataNote(first, { citedOnly: false }), /every source document committed for the job goes on-chain in full/);
  // new contracts, old record: the record is described as what it did
  assert.match(calldataNote(first, next), /In the recorded run, release sent every committed document in full/);
  // new contracts, new record (made up, and the real one now committed)
  assert.match(calldataNote(withTrust(first), next), /only the documents the answer cites go on-chain in full/);
  assert.match(trustNote(first, {}), /would be paid, up to the session cap/);
  assert.match(trustNote(first, next), /This recorded run predates that check/);
  assert.match(trustNote(withTrust(first), next), /refused on-chain \(<code>ValidatorNotTrusted<\/code>/);
  assert.match(trustNote(withTrust(first), next), /The list fails closed: an account whose owner has trusted no validator cannot open a job at all/);
  assert.doesNotMatch(trustNote(withTrust(first), next), /only for accounts whose owner sets that list|an account with no list is protected/, 'the list fails closed; it is not opt-in');
  assert.match(trustNote(withTrust(first), next), /Trust is checked once, when the job opens/);
  const v = runView(first, { facts: now });
  assert.match(v.ctoLine, /keep caps small/);
  assert.match(v.faqStolen, /keep caps small/);
  assert.match(v.riskValidator, /a worker can name itself/);
  assert.match(runView(withTrust(first), { facts: next }).ctoLine, /a job whose validator (?:and worker )?the owner trusts/);
  if (trustNote(aevum, now).includes('ValidatorNotTrusted')) {
    assert.match(calldataNote(aevum, now), /only the documents the answer cites go on-chain in full/);
    assert.match(trustNote(aevum, now), /refused on-chain \(<code>ValidatorNotTrusted<\/code>/);
    assert.match(runView(aevum, { facts: now }).ctoLine, /a job whose validator (?:and worker )?the owner trusts/);
  }
});

test('the DocDec board is the source\'s own record: 5 of 9 pass, C6 1,383 of 1,383, C2 one failed claim, C7b and C8 listed', () => {
  const R = JSON.parse(readFileSync('data/docdec-record.json', 'utf8'));
  const M = JSON.parse(readFileSync('data/docdec-measured.json', 'utf8'));
  const b = docdecBoard(R, M);
  const passing = Object.values(R.claims).filter((c) => c.pass).length + (M.c8.pass ? 1 : 0);
  assert.equal(b.n, Object.keys(R.claims).length + 1);
  assert.equal(b.passN, passing);
  assert.equal(`${b.passN} of ${b.n}`, '5 of 9');
  assert.match(b.pills, />5 PASS</);
  assert.match(b.pills, />4 FAIL</);
  assert.match(b.rows, /1,383 of 1,383 audited answers/);
  assert.doesNotMatch(b.rows, /955/);
  assert.match(b.rows, /pill bad">FAIL<\/span><\/td><td>C2<\/td>/);
  assert.match(b.rows, /<td>C7b<\/td>/);
  assert.match(b.rows, /pill ok">PASS<\/span><\/td><td>C8<\/td>/);
  assert.equal(docdecBoard(null, null), null);
  assert.equal(docdecBoard({ claims: { X: { pass: true, claim: 'x', detail: { nonsense: 1 } } } }, null).passN, 1, 'an unknown or odd claim never throws');
});

test('the spending wall asks for a real amount instead of predicting on garbage', () => {
  const gate = aevum.contracts.FulfilmentGate;
  for (const a of ['', '-1', 'abc', '1e3', ' ', '1..2']) assert.equal(wallView({ to: 'gate', amount: a, spent: '0', revoked: false, cap: 2 }, gate).cls, 'ASK', JSON.stringify(a));
  assert.match(wallView({ to: 'gate', amount: '-5', spent: '0', revoked: false }, gate).text, /Enter an amount of 0 or more tUSD8/);
  assert.equal(wallView({ to: 'gate', amount: '1', spent: '-1', revoked: false }, gate).cls, 'ASK');
  assert.equal(wallView({ to: 'gate', amount: '0', spent: '0', revoked: false, cap: 2 }, gate).cls, 'PASS');
  assert.match(wallView({ to: 'gate', amount: '3', spent: '0', revoked: false, cap: 5 }, gate).text, /^The chain would execute this/);
  assert.match(wallView({ to: 'gate', amount: '3', spent: '0', revoked: false, cap: 2 }, gate).text, /past its 2\.00 tUSD8 cap/);
  assert.equal(tokenAmount('0.50'), 0.5);
  assert.equal(tokenAmount('.5'), 0.5);
  assert.equal(tokenAmount(null), null);
});

test('malformed claims get a plain message with the shape to use: unreadable JSON, and JSON that is not a list', () => {
  const p = aevum.deliverables.job1;
  const r0 = verifyView(p.question, job.sources, p.answer, '{not json');
  assert.equal(r0.cls, 'FAIL');
  assert.match(r0.text, /The claims box is not valid JSON\. It should look like \[\{"doc":0,"start":0,"end":12\}\]/);
  for (const c of ['{"doc":1}', '"text"', '42', 'null']) {
    const r = verifyView(p.question, job.sources, p.answer, c);
    assert.equal(r.cls, 'FAIL', c);
    assert.match(r.text, /^The claims box must be a list in square brackets, like \[\{"doc":0,"start":0,"end":12\}\]/, c);
    assert.doesNotMatch(r.text, /not valid JSON/, `${c} is valid JSON`);
  }
});

test('the re-check plan covers every hash and every balance cell, and the comparisons catch each kind of drift', () => {
  const plan = recheckPlan(aevum);
  assert.equal(plan.receipts.length, aevum.steps.length);
  assert.equal(plan.balances.length, aevum.states.length * parties(aevum).length, 'one cell per party the record snapshots (an attacker identity adds a column)');
  assert.equal(recheckPlan(local), null, 'a local run has nothing on Aevum to re-check');
  const s = aevum.steps.find((x) => x.contract);
  const e = plan.receipts.find((x) => x.hash === s.hash);
  const good = { status: '0x1', blockNumber: '0x' + s.block.toString(16), gasUsed: '0x' + BigInt(s.gasUsed).toString(16), contractAddress: s.contract.toUpperCase().replace('0X', '0x') };
  assert.deepEqual(receiptDiffs(e, good), []);
  assert.match(receiptDiffs(e, { ...good, status: '0x0' })[0], /status success recorded, reverted on chain/);
  assert.match(receiptDiffs(e, { ...good, blockNumber: '0x1' })[0], /block/);
  assert.match(receiptDiffs(e, { ...good, gasUsed: '0x1' })[0], /gas/);
  assert.match(receiptDiffs(e, { ...good, contractAddress: '0x' + '00'.repeat(20) })[0], /contract/);
  assert.deepEqual(receiptDiffs(e, null), ['no receipt on the chain']);
  const b = plan.balances.find((x) => x.expect === '1.00');
  assert.equal(balanceDiff(b, '0x' + (1000000).toString(16).padStart(64, '0')), '');
  assert.equal(balanceDiff(b, '0x0'), '1.00 recorded, 0.00 on chain');
  assert.equal(balanceDiff(b, undefined), 'no balance returned');
  assert.equal(balanceOfData('0xBAD000000000000000000000000000000000BaD0'), '0x70a08231000000000000000000000000bad000000000000000000000000000000000bad0');
});

test('a wallet reused from an earlier run: the page reports what this run paid, not the wallet\'s whole balance', () => {
  const t = JSON.parse(JSON.stringify(local));
  t.states[0].balances.worker = '1.00';
  t.final.balances.worker = '2.00';
  const v = runView(t, { dryrun: dry });
  assert.match(v.kpis, /1\.00 tUSD8<small>to the worker, after PASS \+ re-check \(1\.00 held before this run\)/);
  assert.match(v.final, /2\.00 <small>\+1\.00 in this run; 1\.00 held before it<\/small>/);
  const fresh = runView(local, { dryrun: dry });
  assert.doesNotMatch(fresh.kpis + fresh.final, /held before/, 'a fresh wallet carries no note');
});

test('the verifier\'s rules on the page are the kernel\'s own: every rule the chain does not re-run is named', async () => {
  const { onQuestionRule } = await import('../page/render.mjs');
  const { RULES } = await import('../sdk/verify.mjs');
  const line = onQuestionRule();
  const off = RULES.filter((r) => !r.chain);
  assert.ok(off.length >= 4);
  for (const r of off) assert.ok(line.includes(r.text), r.id);
  for (const r of RULES.filter((x) => x.chain)) assert.ok(!line.includes(r.text), 'a rule the chain re-runs is not listed as signed only: ' + r.id);
  assert.match(line, new RegExp(`signs ${off.length} judgements the chain does not re-run`));
});
