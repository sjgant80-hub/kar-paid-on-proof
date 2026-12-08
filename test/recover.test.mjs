// Recovering earlier runs' escrow: the principal's execute brings back the tUSD8 left in the AgentAccounts it owns,
// and touches nothing else. On the local EVM (SIMULATED): no keys of value, no network.
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeFunctionData } from 'viem';
import { world, K, addr, assert, units } from './helpers.mjs';
import { accountsInRecords, recoveryCall, planRecovery, runRecovery } from '../lib/recover-escrow.mjs';
import { loadRecords, describe } from '../tools/recover-escrow.mjs';

async function setup() {
  const w = await world();
  const token = await w.deploy('MockUSD8');
  const mine1 = await w.deploy('AgentAccount', [addr.owner, token]);
  const mine2 = await w.deploy('AgentAccount', [addr.owner, token]);
  const empty = await w.deploy('AgentAccount', [addr.owner, token]);
  const theirs = await w.deploy('AgentAccount', [addr.stranger, token]);
  for (const a of [mine1, mine2, theirs]) await w.ok(w.send(K.owner, token, 'MockUSD8', 'mint', [a, units(1)]));
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'mint', [addr.owner, units(1)]));
  const records = [
    { file: 'runs/aevum-2026-12-08.json', trail: { contracts: { AgentAccount: mine1 } } },
    { file: 'runs/aevum-2026-12-08T13-51-44-459Z.json', trail: { contracts: { AgentAccount: mine2 } } },
    { file: 'runs/aevum.json', trail: { contracts: { AgentAccount: mine2.toLowerCase() } } }, // the same account, named twice
    { file: 'runs/aevum-failed-x.json', trail: { contracts: { AgentAccount: empty } } },
    { file: 'runs/someone-else.json', trail: { contracts: { AgentAccount: theirs } } },
    { file: 'runs/aevum-old.json', trail: { contracts: {} } }, // no account in it
  ];
  return { w, token, mine1, mine2, empty, theirs, records };
}
const bal = (w, token, a) => w.read(token, 'MockUSD8', 'balanceOf', [a]);

test('accountsInRecords: each AgentAccount once, with every record that names it; records without one are passed over', () => {
  const a = '0x' + 'ab'.repeat(20);
  const got = accountsInRecords([
    { file: 'x', trail: { contracts: { AgentAccount: a } } }, { file: 'y', trail: { contracts: { AgentAccount: a.toUpperCase().replace('0X', '0x') } } },
    { file: 'z', trail: { contracts: { AgentAccount: 'not an address' } } }, { file: 'n', trail: null }, { file: 'm', trail: {} },
  ]);
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].files, ['x', 'y']);
  assert.equal(got[0].account.toLowerCase(), a);
});

test('recoveryCall: the owner\'s execute(token, 0, transfer(principal, amount))', async () => {
  const { w } = await setup();
  const c = recoveryCall('0x' + '11'.repeat(20), addr.owner, 7n);
  assert.equal(c.args[0], '0x' + '11'.repeat(20));
  assert.equal(c.args[1], 0n);
  assert.equal(c.args[2], c.transfer);
  const d = decodeFunctionData({ abi: w.art.MockUSD8.abi, data: c.transfer });
  assert.equal(d.functionName, 'transfer');
  assert.deepEqual(d.args, [addr.owner, 7n]);
});

test('SIMULATED: the plan recovers only accounts the principal owns that hold tUSD8; the run brings exactly that back', async () => {
  const { w, token, mine1, mine2, empty, theirs, records } = await setup();
  const plan = await planRecovery({ chain: w.chain, art: w.art, token, principal: addr.owner, records });
  const by = Object.fromEntries(plan.items.map((i) => [i.account, i]));
  assert.equal(plan.items.length, 4);
  assert.equal(by[mine1].action, 'recover');
  assert.equal(by[mine2].action, 'recover');
  assert.deepEqual(by[mine2].files, ['runs/aevum-2026-12-08T13-51-44-459Z.json', 'runs/aevum.json']);
  assert.equal(by[empty].action, 'skip');
  assert.equal(by[empty].why, 'it holds no tUSD8');
  assert.equal(by[theirs].action, 'skip');
  assert.equal(by[theirs].why, `its owner is ${addr.stranger}, not the principal`);
  assert.equal(by[theirs].call, undefined);
  assert.equal(plan.total, units(2));
  const text = describe(plan).join('\n');
  assert.match(text, /RECOVER .*holds 1\.00 tUSD8/);
  assert.match(text, /total to bring back: 2\.00 tUSD8/);

  const p0 = await bal(w, token, addr.owner);
  const log = [];
  const simulated = [];
  const results = await runRecovery({ chain: w.chain, art: w.art, key: K.owner, plan, simulate: async (i) => simulated.push(i.account), log: (l) => log.push(l) });
  assert.deepEqual(simulated, [mine1, mine2]);
  assert.equal((await bal(w, token, addr.owner)) - p0, units(2));
  for (const a of [mine1, mine2]) assert.equal(await bal(w, token, a), 0n);
  assert.equal(await bal(w, token, theirs), units(1));
  const done = results.filter((r) => r.action === 'recovered');
  assert.equal(done.length, 2);
  for (const r of done) {
    assert.equal(r.ok, true);
    assert.equal(r.amount, '1.00');
    assert.equal(r.accountAfter, '0.00');
    assert.match(r.hash, /^0x[0-9a-f]{64}$/);
  }
  assert.equal(results.filter((r) => r.action === 'skip').length, 2);
  assert.equal(log.filter((l) => l.startsWith('✓ recovered 1.00 tUSD8')).length, 2);
  // a second pass finds nothing left to move
  const again = await planRecovery({ chain: w.chain, art: w.art, token, principal: addr.owner, records });
  assert.equal(again.total, 0n);
});

test('SIMULATED: a dry run that fails stops before anything is sent; a key that is not the owner is refused on-chain', async () => {
  const { w, token, mine1, records } = await setup();
  const plan = await planRecovery({ chain: w.chain, art: w.art, token, principal: addr.owner, records });
  await assert.rejects(runRecovery({ chain: w.chain, art: w.art, key: K.owner, plan, simulate: async () => { throw new Error('would revert'); } }), /would revert/);
  assert.equal(await bal(w, token, mine1), units(1));
  await assert.rejects(runRecovery({ chain: w.chain, art: w.art, key: K.stranger, plan }), /NotOwner/);
  assert.equal(await bal(w, token, mine1), units(1));
});

test('SIMULATED: a call that lands short is caught: a token that returns false, or a principal that does not gain the amount', async () => {
  const { w, token, mine1, records } = await setup();
  const plan = await planRecovery({ chain: w.chain, art: w.art, token, principal: addr.owner, records });
  // the token says false and moves nothing: execute succeeds, the account still holds 1.00
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [1]));
  await assert.rejects(runRecovery({ chain: w.chain, art: w.art, key: K.owner, plan }), (e) => {
    assert.match(e.message, new RegExp(`recovery from ${mine1} did not land as planned \\(success, account left 1\\.00\\)`));
    assert.equal(e.results.length, 1);
    assert.equal(e.results[0].ok, false);
    return true;
  });
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [0]));
  // the account is emptied but the principal's balance does not rise by the amount (read through an adapter that
  // reports the principal's balance unchanged): still caught
  let reads = 0;
  const liar = { ...w.chain, read: async (to, abi, fn, args) => {
    const v = await w.chain.read(to, abi, fn, args);
    if (fn === 'balanceOf' && args[0] === addr.owner) return reads++ === 0 ? v : v - 1n;
    return v;
  } };
  await assert.rejects(runRecovery({ chain: liar, art: w.art, key: K.owner, plan }), /did not land as planned \(success, account left 0\.00\)/);
});

test('an account that cannot be read is listed, not guessed', async () => {
  const { w, token } = await setup();
  const failing = { ...w.chain, read: async () => { throw new Error('node down\nmore detail'); } };
  const plan = await planRecovery({ chain: failing, art: w.art, token, principal: addr.owner, records: [{ file: 'f', trail: { contracts: { AgentAccount: addr.bob } } }] });
  assert.equal(plan.items[0].owner, null);
  assert.equal(plan.items[0].action, 'skip');
  assert.equal(plan.items[0].why, 'could not read it: node down');
  assert.equal(plan.total, 0n);
  const noCode = await planRecovery({ chain: w.chain, art: w.art, token, principal: addr.owner, records: [{ file: 'f', trail: { contracts: { AgentAccount: addr.bob } } }] });
  assert.match(noCode.items[0].why, /^could not read it: /);
});

test('loadRecords reads runs/aevum*.json only; the committed records name the two earlier accounts', () => {
  const root = mkdtempSync(join(tmpdir(), 'kpp-recover-'));
  try {
    mkdirSync(join(root, 'runs'));
    writeFileSync(join(root, 'runs', 'aevum.json'), JSON.stringify({ contracts: { AgentAccount: addr.bob } }));
    writeFileSync(join(root, 'runs', 'aevum-2026-12-08.json'), JSON.stringify({ contracts: { AgentAccount: addr.carol } }));
    writeFileSync(join(root, 'runs', 'local.json'), JSON.stringify({ contracts: { AgentAccount: addr.alice } }));
    writeFileSync(join(root, 'runs', 'index.json'), '{}');
    assert.deepEqual(loadRecords(join(root, 'runs')).map((r) => r.file.split('/').pop()), ['aevum-2026-12-08.json', 'aevum.json']);
    assert.deepEqual(loadRecords(join(root, 'nope')), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const committed = accountsInRecords(loadRecords('runs'));
  const want = new Set(loadRecords('runs').map((r) => r.trail.contracts?.AgentAccount?.toLowerCase()).filter(Boolean));
  assert.equal(committed.length, want.size);
  assert.ok(committed.length >= 2, 'the two earlier Aevum runs each left an account');
});
