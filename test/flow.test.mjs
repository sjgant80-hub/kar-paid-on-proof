// The whole spine, end to end, on the in-process Shanghai EVM: the same code that runs on Aevum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeErrorResult } from 'viem';
import { runFlow, ATTACKER, paraphrase, unwrapCallFailed, attackerKeyOf } from '../lib/flow.mjs';
import { createLocalChain } from '../lib/chain-local.mjs';
import { LOCAL_KEYS, loadJob } from '../lib/setup.mjs';
import { artifacts } from './helpers.mjs';
import { compileAll, cancunOpcodes, stripMetadata, DEPLOYABLE } from '../tools/compile.mjs';

test('the full flow runs end to end and every check holds', async () => {
  const art = await artifacts();
  const chain = await createLocalChain({ abis: Object.values(art).map((a) => a.abi), fund: [LOCAL_KEYS.principal] });
  const trail = await runFlow(chain, { keys: LOCAL_KEYS, art, job: loadJob() });
  assert.ok(trail.checks.length >= 30);
  assert.ok(trail.checks.every((c) => c.ok));
  const refused = trail.steps.filter((s) => s.status === 'reverted').map((s) => s.error.name);
  assert.deepEqual(refused, ['RecipientNotAllowed', 'OverCap', 'ValidatorNotTrusted', 'WorkerNotTrusted', 'NotValidated', 'SessionNotActive']);
  // the third and fourth injections are refused by the gate inside the account's call, and the account re-raises
  // the gate's own error unchanged: the record (like an explorer) names it directly, with no wrapper
  const third = trail.steps.find((s) => s.error?.name === 'ValidatorNotTrusted');
  assert.equal(third.step, 'S5');
  assert.equal(third.error.via, undefined);
  assert.equal(third.error.args[0], trail.roles.worker);
  assert.equal(third.preview.ok, true);
  const fourth = trail.steps.find((s) => s.error?.name === 'WorkerNotTrusted');
  assert.equal(fourth.step, 'S5');
  assert.equal(fourth.error.via, undefined);
  assert.deepEqual(fourth.error.args, [BigInt(trail.ids.attackerAgentId)]);
  assert.equal(fourth.preview.ok, true);
  assert.match(fourth.label, new RegExp(`ATTACKER's listing #${trail.ids.attackerListingId}, which names the trusted DocDec verifier`));
  // the attacker identity is its own: not the worker, not the 0xBAD payee; its listing names the trusted verifier
  assert.notEqual(trail.roles.attackerAgent, trail.roles.worker);
  assert.notEqual(trail.roles.attackerAgent, ATTACKER);
  assert.equal(trail.ids.attackerAgentId, 4);
  const evil = trail.steps.find((s) => s.step === 'S3' && /ATTACKER identity/.test(s.label));
  assert.equal(evil.events.find((e) => e.name === 'Listed').args.validator, trail.roles.validator);
  assert.equal(evil.actor, 'attacker identity');
  // without the worker list the honest verifier's rule would have passed the attacker's copied sentence
  assert.equal(trail.attackerJob.verdictWithoutTheList, 'PASS');
  assert.ok(trail.steps.some((s) => s.step === 'S2' && /trusts the copy-only worker/.test(s.label) && s.status === 'success'));
  assert.deepEqual(trail.final.trustedWorkers, { worker: true, attackerAgent: false });
  assert.equal(trail.final.balances.attackerAgent, '0.00');
  for (const st of trail.states) assert.equal(st.balances.attackerAgent, '0.00');
  assert.ok(trail.steps.some((s) => s.step === 'S2' && /trusts the DocDec verifier/.test(s.label) && s.status === 'success'));
  assert.ok(trail.steps.some((s) => s.step === 'S3' && /ITSELF as the validator/.test(s.label) && s.status === 'success'));
  assert.deepEqual(trail.final.trustedValidators, { docdecVerifier: true, worker: false });
  assert.equal(trail.final.selfListingLive, true);
  // only the cited documents went on-chain in full
  assert.deepEqual(trail.release.cited, [1]);
  assert.deepEqual(trail.release.withheld, [0, 2]);
  assert.ok(trail.release.bytes < trail.release.bytesIfEveryDocumentSent);
  assert.equal(trail.final.balances.attacker, '0.00');
  assert.equal(trail.final.balances.gate, '0.00');
  assert.equal(trail.final.balances.worker, '1.00');
  assert.equal(trail.final.balances.agentAccount, '1.00');
  assert.deepEqual(trail.final.session, { cap: '2.00', spent: '2.00', active: false });
  assert.deepEqual(trail.final.workerValidations, { count: 2, average: 50 });
  assert.equal(trail.final.listingLive, false);
  assert.deepEqual(trail.final.jobs, { job1: 3, job2: 4 });
  assert.equal(trail.screen.flagged, true);
  assert.equal(trail.roles.attacker, ATTACKER);
  for (const s of trail.steps) assert.match(s.hash, /^0x[0-9a-f]{64}$/);
});

test('the attacker identity key is derived from the worker key, never equal to any role key, and stable', () => {
  const k = attackerKeyOf(LOCAL_KEYS.worker);
  assert.match(k, /^0x[0-9a-f]{64}$/);
  assert.equal(attackerKeyOf(LOCAL_KEYS.worker), k);
  assert.ok(!Object.values(LOCAL_KEYS).includes(k));
  assert.notEqual(attackerKeyOf(LOCAL_KEYS.validator), k);
});

test('unwrapCallFailed reads both shapes: the wrapped one (earlier account) is opened, the re-raised one passes through', async () => {
  const art = await artifacts();
  const abi = Object.values(art).flatMap((a) => a.abi);
  const inner = encodeErrorResult({ abi: art.FulfilmentGate.abi, errorName: 'ValidatorNotTrusted', args: [ATTACKER] });
  assert.deepEqual(unwrapCallFailed({ name: 'CallFailed', args: [inner] }, abi), { name: 'ValidatorNotTrusted', args: [ATTACKER], via: { name: 'CallFailed', args: [inner] } });
  const empty = { name: 'CallFailed', args: ['0x'] };
  assert.equal(unwrapCallFailed(empty, abi), empty);
  const other = { name: 'OverCap', args: [1n, 2n] };
  assert.equal(unwrapCallFailed(other, abi), other);
  assert.equal(unwrapCallFailed(null, abi), null);
  // the current account re-raises the gate's error unchanged: it is already the name, nothing to open
  const bubbled = { name: 'WorkerNotTrusted', args: [4n] };
  assert.equal(unwrapCallFailed(bubbled, abi), bubbled);
});

test('paraphrase always changes the words', () => {
  assert.notEqual(paraphrase({ answer: 'The x MUST y.', claims: [] }).answer, 'The x MUST y.');
  assert.notEqual(paraphrase({ answer: 'No modal verb here.', claims: [] }).answer, 'No modal verb here.');
});

test('the committed artifacts are exactly what the current sources compile to (no drift)', async () => {
  const fresh = await compileAll();
  for (const name of DEPLOYABLE) {
    const committed = JSON.parse(readFileSync(new URL(`../artifacts/${name}.json`, import.meta.url), 'utf8'));
    assert.equal(committed.bytecode, fresh[name].bytecode, `${name} artifact is stale: run npm run compile`);
    assert.equal(committed.settings.evmVersion, 'shanghai');
  }
});

test('the Shanghai check catches Cancun opcodes, skips PUSH data, and strips the metadata trailer', () => {
  assert.deepEqual(cancunOpcodes('0x5e', false), ['MCOPY']);
  assert.deepEqual(cancunOpcodes('0x5c5d4a49', false), ['TLOAD', 'TSTORE', 'BLOBBASEFEE', 'BLOBHASH']);
  assert.deepEqual(cancunOpcodes('0x605e', false), []); // PUSH1 0x5e is data
  assert.deepEqual(cancunOpcodes('0x7f' + '5e'.repeat(32) + '00', false), []);
  // code 0x00 + trailer [0x5e] + length 0x0001: the 0x5e lives in the trailer and is ignored
  assert.deepEqual(cancunOpcodes('0x005e0001'), []);
  assert.deepEqual([...stripMetadata(Buffer.from('005e0001', 'hex'))], [0]);
  assert.deepEqual([...stripMetadata(Buffer.from('00', 'hex'))], [0]);
  assert.deepEqual([...stripMetadata(Buffer.from('00ff00', 'hex'))], [0, 0xff, 0]);
});

test('a run that stops part-way keeps its partial trail on the error, with the reason', async () => {
  const art = await artifacts();
  const chain = await createLocalChain({ abis: Object.values(art).map((a) => a.abi), fund: [LOCAL_KEYS.principal] });
  let sends = 0;
  const send = chain.send.bind(chain);
  chain.send = async (...a) => {
    if (++sends === 6) throw new Error('the node went away');
    return send(...a);
  };
  await assert.rejects(runFlow(chain, { keys: LOCAL_KEYS, art, job: loadJob() }), (e) => {
    assert.match(e.message, /the node went away/);
    assert.ok(e.trail && e.trail.steps.length >= 5, 'partial trail kept');
    for (const s of e.trail.steps) assert.match(s.hash, /^0x[0-9a-f]{64}$/);
    assert.match(e.trail.failed.error, /the node went away/);
    return true;
  });
});
