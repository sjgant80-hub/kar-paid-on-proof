// docs/SUBMISSION.md is generated from the record (tools/fill-submission.mjs): the committed file must be exactly
// what the generator writes, and every hash and address in it must come from the record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { submissionText, loadSubmissionContext, firstCommitFromText, OUT, VIDEO_PLACEHOLDER, NAME } from '../tools/fill-submission.mjs';

const index = JSON.parse(readFileSync('runs/index.json', 'utf8'));
const trail = index.aevum ? JSON.parse(readFileSync('runs/aevum.json', 'utf8')) : null;
const committed = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';

test('docs/SUBMISSION.md is the generator\'s output for the committed record (run node tools/fill-submission.mjs)', { skip: !trail }, () => {
  const ctx = loadSubmissionContext(committed);
  ctx.first = firstCommitFromText(committed); // the line as committed: the check must not depend on clone depth
  assert.ok(ctx.first, 'the in-window line names the first commit');
  assert.equal(committed.replace(/\r\n/g, '\n'), submissionText(trail, ctx));
});

test('the submission carries every field the form asks for and the evidence the judges check', { skip: !trail }, () => {
  for (const f of [`**Project name:** ${NAME}`, `**Demo video:** ${VIDEO_PLACEHOLDER}`, '**Team / builder:** Kar', 'https://www.ai-nativesolutions.com', '**Track:** Aevum Builder Challenge #1', '**Logo:** `icon.svg`', '**Tags:** erc-8004, agent-payments, session-keys, aevum, qday', '**Built in the window:**', '## State changes', '## Safety and controls', '## Known constraints', '## Reproduce', 'node tools/verify-run.mjs', 'Requires Node 22']) {
    assert.ok(committed.includes(f), f);
  }
  for (const s of trail.steps.filter((x) => x.status === 'reverted')) assert.ok(committed.includes(s.hash), `refusal ${s.label}`);
  for (const re of [/grant the session key/i, /lists a job/i, /escrows/i, /signs PASS/i, /releases/i, /refund/i, /revokes/i]) {
    const s = trail.steps.find((x) => re.test(x.label) && x.status === 'success');
    assert.ok(s && committed.includes(s.hash), String(re));
  }
  for (const st of trail.states) assert.ok(committed.includes(`| ${st.block} | ${st.balances.principal} | ${st.balances.agentAccount} | ${st.balances.gate} | ${st.balances.worker} | ${st.balances.attacker} |`), st.after);
  assert.match(committed, /Expiry:\*\* enforced and tested at the exact second.*not exercised on the testnet/);
});

test('nothing in the submission is typed by hand: every hash and address in it is in the record', { skip: !trail }, () => {
  const known = new Set([...trail.steps.map((s) => s.hash), ...Object.values(trail.roles), ...Object.values(trail.contracts)].map((x) => x.toLowerCase()));
  for (const h of trail.states) known.add(h.hash.toLowerCase());
  const ctx = loadSubmissionContext(committed);
  for (const h of ctx.history) for (const a of Object.values(h.contracts)) known.add(a.toLowerCase());
  for (const m of committed.matchAll(/0x[0-9a-fA-F]{64}\b|0x[0-9a-fA-F]{40}\b/g)) assert.ok(known.has(m[0].toLowerCase()), m[0]);
});

test('the README says what the record says: no pre-run text, verification per contract from the explorer receipt', { skip: !trail }, async () => {
  const { fillReadme } = await import('../lib/record-fill.mjs');
  const readme = readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n');
  const verify = JSON.parse(readFileSync('receipts/aevum-verify.json', 'utf8'));
  assert.equal(fillReadme(readme, trail, verify), readme, 'the address block is the one the record writes');
  for (const r of verify.explorer.results) assert.ok(readme.includes(r.ok ? `[verified](${r.url})` : 'not verified ('), r.contract);
  for (const stale of [/until then the run shown/i, /not working yet/i, /once the testnet run/i, /compare against `eth_getCode`/]) assert.doesNotMatch(readme, stale);
  for (const need of ['Node 22 or newer and npm', 'https://faucet.qday.info/en', 'KAR_KEYS_FILE', 'WITNESS_DIR', 'git clone --depth 1 --branch v0.7 https://github.com/sjgant80-hub/witness.git .witness', '-v "$PWD/runs:/app/runs"', 'node tools/verify-run.mjs', '# Kar Paid-on-Proof']) assert.ok(readme.includes(need), need);
});

test('the worker line says how much this run paid when the wallet held tUSD8 before it', async () => {
  const { workerHeld } = await import('../tools/fill-submission.mjs');
  assert.equal(workerHeld([{ balances: { worker: '1.00' } }], { final: { balances: { worker: '2.00' } } }), ': it held 1.00 before this run (from the earlier run below) and this run paid it 1.00');
  assert.equal(workerHeld([{ balances: { worker: '0.00' } }], { final: { balances: { worker: '1.00' } } }), '');
  assert.equal(workerHeld([], { final: { balances: { worker: '1.00' } } }), '');
});
