// tools/verify-run.mjs, offline: the decoding and comparing parts, and the whole check against a stub RPC built
// from the record itself (all MATCH), then against stubs that drift in each way the chain could disagree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeErrorResult, encodeAbiParameters } from 'viem';
import { decodeRevert, errorDiff, revertData, verifyRun, loadAbis, rpcClient } from '../tools/verify-run.mjs';
import { units } from '../sdk/index.mjs';

const trail = JSON.parse(readFileSync('runs/aevum.json', 'utf8'));
const abis = loadAbis();
const acct = abis.find((a) => a.name === 'AgentAccount').abi;
const gate = abis.find((a) => a.name === 'FulfilmentGate').abi;
const TRUST = [{ type: 'error', name: 'ValidatorNotTrusted', inputs: [{ type: 'address', name: 'validator' }] }];

test('reverts decode against the artifacts, a failed inner call one level in, and garbage never throws', () => {
  const bad = '0xBAD000000000000000000000000000000000BaD0';
  assert.deepEqual(decodeRevert(encodeErrorResult({ abi: acct, errorName: 'RecipientNotAllowed', args: [bad] }), abis), { name: 'RecipientNotAllowed', args: [bad] });
  assert.deepEqual(decodeRevert(encodeErrorResult({ abi: acct, errorName: 'OverCap', args: [1000000n, 10000000000n] }), abis), { name: 'OverCap', args: ['1000000', '10000000000'] });
  assert.deepEqual(decodeRevert(encodeErrorResult({ abi: gate, errorName: 'NotValidated', args: [0] }), abis), { name: 'NotValidated', args: ['0'] });
  const inner = encodeErrorResult({ abi: TRUST, errorName: 'ValidatorNotTrusted', args: [bad] });
  const wrapped = encodeErrorResult({ abi: acct, errorName: 'CallFailed', args: [encodeErrorResult({ abi: gate, errorName: 'ListingNotLive' })] });
  assert.deepEqual(decodeRevert(wrapped, abis), { name: 'CallFailed', args: [encodeErrorResult({ abi: gate, errorName: 'ListingNotLive' })], inner: { name: 'ListingNotLive', args: [] } });
  assert.equal(decodeRevert(encodeErrorResult({ abi: acct, errorName: 'CallFailed', args: [inner] }), [...abis, { name: 'x', abi: TRUST }]).inner.name, 'ValidatorNotTrusted');
  assert.equal(decodeRevert('0x08c379a0' + encodeAbiParameters([{ type: 'string' }], ['no']).slice(2), abis).name, 'Error');
  for (const g of [undefined, null, '', '0x', 'zz', 42, '0x1234', '0xdeadbeef']) assert.doesNotThrow(() => decodeRevert(g, abis), String(g));
  assert.equal(decodeRevert('0xdeadbeef', abis).name, 'UnknownRevert');
});

test('recorded and replayed errors agree when they should, addresses case-blind, inner errors either way', () => {
  assert.equal(errorDiff({ name: 'RecipientNotAllowed', args: ['0xBAD000000000000000000000000000000000BaD0'] }, { name: 'RecipientNotAllowed', args: ['0xbad000000000000000000000000000000000bad0'] }), '');
  assert.equal(errorDiff({ name: 'NotValidated', args: [0] }, { name: 'NotValidated', args: ['0'] }), '');
  assert.equal(errorDiff({ name: 'ValidatorNotTrusted', args: ['0x1'] }, { name: 'CallFailed', args: ['0xab'], inner: { name: 'ValidatorNotTrusted', args: ['0x1'] } }), '');
  assert.equal(errorDiff({ name: 'CallFailed', args: ['0xab'] }, { name: 'CallFailed', args: ['0xAB'], inner: { name: 'X', args: [] } }), '');
  assert.match(errorDiff({ name: 'OverCap', args: ['1', '2'] }, { name: 'OverCap', args: ['1', '3'] }), /OverCap\(1, 2\) recorded, OverCap\(1, 3\) on replay/);
  assert.match(errorDiff({ name: 'SessionNotActive', args: [] }, null), /on replay/);
});

test('revert data is found wherever the node puts it', () => {
  assert.equal(revertData({ data: '0x12345678aa' }), '0x12345678aa');
  assert.equal(revertData({ data: { data: '0x12345678bb' } }), '0x12345678bb');
  assert.equal(revertData({ message: 'execution reverted: 0x12345678cc' }), '0x12345678cc');
  assert.equal(revertData({ message: 'execution reverted' }), null);
  assert.equal(revertData(null), null);
});

// a stub Aevum that answers from the record: receipts, the refused transactions' replays, and the balances
function stubChain(t, tweak = {}) {
  const byHash = new Map(t.steps.map((s) => [s.hash, s]));
  // a refusal raised inside the account's call (the gate's ValidatorNotTrusted) reaches the chain wrapped in the
  // account's CallFailed, as the record keeps it under error.via with the inner revert bytes
  const encode = (e) => (e.via && e.via.name === 'CallFailed' ? encodeErrorResult({ abi: acct, errorName: 'CallFailed', args: e.via.args })
    : e.name === 'NotValidated' ? encodeErrorResult({ abi: gate, errorName: e.name, args: e.args.map(Number) })
    : encodeErrorResult({ abi: [acct, gate].find((a) => a.some((x) => x.type === 'error' && x.name === e.name)) || acct, errorName: e.name, args: e.name === 'OverCap' ? e.args.map(BigInt) : e.name === 'WorkerNotTrusted' ? e.args.map(BigInt) : e.args }));
  const party = { [t.roles.principal.toLowerCase()]: 'principal', [t.contracts.AgentAccount.toLowerCase()]: 'agentAccount', [t.contracts.FulfilmentGate.toLowerCase()]: 'gate', [t.roles.worker.toLowerCase()]: 'worker', [t.roles.attacker.toLowerCase()]: 'attacker', ...(t.roles.attackerAgent ? { [t.roles.attackerAgent.toLowerCase()]: 'attackerAgent' } : {}) };
  return async (method, params) => {
    if (tweak.down) throw new Error('fetch failed');
    if (method === 'eth_chainId') return { result: '0x' + (tweak.chainId ?? t.chainId).toString(16) };
    if (method === 'eth_getTransactionReceipt') {
      const s = byHash.get(params[0]);
      if (!s || tweak.missing === s.hash) return { result: null };
      return { result: { status: s.status === 'success' ? '0x1' : '0x0', blockNumber: '0x' + Number(s.block).toString(16), gasUsed: '0x' + (BigInt(s.gasUsed) + (tweak.gasHash === s.hash ? 1n : 0n)).toString(16), contractAddress: s.contract || null } };
    }
    if (method === 'eth_getTransactionByHash') return { result: { hash: params[0], from: t.roles.principal, to: t.contracts.AgentAccount, input: params[0], value: '0x0', gas: '0x100000' } };
    if (method === 'eth_call' && params[0].to.toLowerCase() === t.contracts.tUSD8.toLowerCase()) {
      const who = party['0x' + params[0].data.slice(-40)];
      const block = Number(params[1]);
      const st = t.states.find((x) => x.block === block);
      let v = units(st.balances[who]);
      if (tweak.attackerPaid && who === 'attacker') v += units(1);
      return { result: '0x' + v.toString(16).padStart(64, '0') };
    }
    if (method === 'eth_call') {
      const s = byHash.get(params[0].data);
      if (tweak.noRevert === s.hash) return { result: '0x' };
      const e = tweak.otherError === s.hash ? { name: 'SessionNotActive', args: [] } : s.error;
      return { error: { code: 3, message: 'execution reverted', data: encode(e) } };
    }
    throw new Error('unexpected ' + method);
  };
}

test('the whole check matches the record against a chain that agrees with it', async () => {
  const r = await verifyRun(trail, { rpc: stubChain(trail), abis });
  const refused = trail.steps.filter((s) => s.status === 'reverted').length;
  assert.equal(r.mismatch, 0, r.lines.filter((l) => l.startsWith('MISMATCH')).join('\n'));
  // the chain id, every receipt, every refusal replayed, and every balance each snapshot holds (an attacker identity
  // in the record adds a party)
  assert.equal(r.match, 1 + trail.steps.length + refused + trail.states.reduce((a, st) => a + Object.keys(st.balances).length, 0));
  assert.ok(r.lines.every((l) => /^(MATCH   |MISMATCH) /.test(l)));
  assert.ok(r.lines.some((l) => /refusal .*reverts OverCap\(1000000, 10000000000\)/.test(l)));
});

test('each kind of drift is a MISMATCH line, and an unreachable RPC is never a pass', async () => {
  const pick = (n) => trail.steps.filter((s) => s.status === 'reverted')[n].hash;
  const ok = trail.steps.find((s) => s.status === 'success').hash;
  const cases = [
    [{ chainId: 1 }, /chain id 44005: the RPC is chain 1/],
    [{ missing: ok }, /no receipt on the chain/],
    [{ gasHash: ok }, /gas .* recorded, .* on chain/],
    [{ noRevert: pick(0) }, /did not revert/],
    [{ otherError: pick(1) }, /recorded, SessionNotActive\(\) on replay/],
    [{ attackerPaid: true }, /balance  attacker .*0\.00 recorded, 1\.00 on chain/],
  ];
  for (const [tw, re] of cases) {
    const r = await verifyRun(trail, { rpc: stubChain(trail, tw), abis });
    assert.ok(r.mismatch >= 1, JSON.stringify(tw));
    assert.ok(r.lines.some((l) => l.startsWith('MISMATCH') && re.test(l)), `${JSON.stringify(tw)}: ${re}`);
  }
  const down = await verifyRun(trail, { rpc: stubChain(trail, { down: true }), abis });
  assert.equal(down.match, 0);
  assert.ok(down.mismatch > 0);
  const loc = await verifyRun(JSON.parse(readFileSync('runs/local.json', 'utf8')), { rpc: stubChain(trail), abis });
  assert.equal(loc.match, 0);
  assert.match(loc.lines[0], /not an Aevum run/);
});

test('the RPC client retries, then says plainly that nobody answered', async () => {
  let n = 0;
  const flaky = rpcClient('http://x', { retries: 2, wait: async () => {}, fetchImpl: async () => { if (++n < 3) throw new Error('reset'); return { ok: true, json: async () => ({ result: '0x1' }) }; } });
  assert.deepEqual(await flaky('eth_chainId', []), { result: '0x1' });
  const dead = rpcClient('http://x', { retries: 1, wait: async () => {}, fetchImpl: async () => ({ ok: false, status: 503 }) });
  await assert.rejects(dead('eth_chainId', []), /no answer from http:\/\/x \(HTTP 503\)/);
  const err = rpcClient('http://x', { retries: 0, fetchImpl: async () => ({ ok: true, json: async () => ({ error: { message: 'execution reverted', data: '0x12345678' } }) }) });
  assert.deepEqual(await err('eth_call', []), { error: { message: 'execution reverted', data: '0x12345678' } });
});
