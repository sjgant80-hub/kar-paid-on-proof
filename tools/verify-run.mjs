#!/usr/bin/env node
// verify-run.mjs — re-check the recorded testnet run against Aevum, read-only. No keys, nothing signed or sent.
//   node tools/verify-run.mjs [runs/aevum.json] [--rpc <url>]
// For every recorded transaction: the chain's receipt must match the record (status, block, gas used, and for a
// deployment the contract address). Every refused transaction is replayed with eth_call at the block before it,
// and the revert data is decoded against the ABIs in artifacts/ (a CallFailed from the smart account is decoded
// one level in); the error and its arguments must match the record. Then each party's tUSD8 (balanceOf) is read
// at every block in states[] and compared with the record. One MATCH or MISMATCH line each, then a total; the exit
// code is 1 on any mismatch or unanswered call. The comparisons are page/render.mjs's, the same ones the live
// page's "Re-check on Aevum now" button runs.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeErrorResult } from 'viem';
import { recheckPlan, receiptDiffs, balanceDiff, balanceOfData, hexBlock, errOf, AEVUM_RPC, short } from '../page/render.mjs';

export function loadAbis(dir = 'artifacts') {
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ name: f.replace(/\.json$/, ''), abi: JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).abi }));
}

// revert data → { name, args } against the artifacts' ABIs (and the built-in Error(string) / Panic(uint256));
// a CallFailed(bytes) carries the inner call's revert data, which is decoded too, as .inner
export function decodeRevert(data, abis, depth = 0) {
  if (typeof data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(data) || data.length < 10) return { name: 'EmptyRevert', args: [] };
  for (const a of [...abis.map((x) => x.abi), []]) {
    try {
      const r = decodeErrorResult({ abi: a, data });
      const out = { name: r.errorName, args: (r.args || []).map((x) => String(x)) };
      if (r.errorName === 'CallFailed' && depth < 3 && r.args && typeof r.args[0] === 'string') out.inner = decodeRevert(r.args[0], abis, depth + 1);
      return out;
    } catch { /* not this ABI */ }
  }
  return { name: 'UnknownRevert', args: [data.slice(0, 10)] };
}

// the recorded error against the decoded one: '' when they agree (addresses compared case-blind), else why not
export function errorDiff(recorded, decoded) {
  const r = recorded || {};
  const d = decoded || {};
  const norm = (xs) => (xs || []).map((x) => String(x).toLowerCase());
  const same = (a, b) => a && b && a.name === b.name && JSON.stringify(norm(a.args)) === JSON.stringify(norm(b.args));
  if (same(r, d)) return '';
  // the record may keep only the inner error of a failed call, or the call and its raw inner data
  if (d.inner && (same(r, d.inner) || (r.inner && same(r.inner, d.inner) && r.name === d.name))) return '';
  if (r.name === 'CallFailed' && d.name === 'CallFailed' && norm(r.args)[0] === norm(d.args)[0]) return '';
  const show = (e) => (e && e.name ? `${e.name}(${(e.args || []).join(', ')})${e.inner ? ` → ${show(e.inner)}` : ''}` : 'nothing');
  return `${show(r)} recorded, ${show(d)} on replay`;
}

// the revert data inside a JSON-RPC error answer, wherever the node put it
export function revertData(err) {
  if (!err) return null;
  const pick = (x) => (typeof x === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(x) ? x : null);
  return pick(err.data) || pick(err.data && err.data.data) || pick(err.data && err.data.result) || (typeof err.message === 'string' && (err.message.match(/0x[0-9a-fA-F]{8,}/) || [])[0]) || null;
}

// a JSON-RPC caller over fetch: resolves { result } or { error } (an error answer is data here, not a throw)
export function rpcClient(url, { retries = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)), fetchImpl = fetch } = {}) {
  let id = 0;
  return async (method, params) => {
    let last;
    for (let i = 0; i <= retries; i++) {
      try {
        const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        return j.error ? { error: j.error } : { result: j.result };
      } catch (e) {
        last = e;
        if (i < retries) await wait(1000 * (i + 1));
      }
    }
    throw new Error(`${method}: no answer from ${url} (${last && last.message})`);
  };
}

// the whole check. rpc(method, params) → { result } | { error }. Returns the lines and the totals; never throws
// for a mismatch (a call that gets no answer at all counts as a mismatch, with its reason).
export async function verifyRun(trail, { rpc, abis, log = () => {} }) {
  const plan = recheckPlan(trail);
  const lines = [];
  let match = 0;
  let mismatch = 0;
  const say = (ok, what) => { const l = `${ok ? 'MATCH   ' : 'MISMATCH'} ${what}`; lines.push(l); log(l); ok ? match++ : mismatch++; };
  if (!plan) {
    say(false, `the record is a ${trail.network} run, not an Aevum run: nothing to re-read`);
    return { lines, match, mismatch };
  }
  const call = async (m, p) => { try { return await rpc(m, p); } catch (e) { return { lost: e.message }; } };

  const cid = await call('eth_chainId', []);
  say(cid.result !== undefined && Number(cid.result) === Number(plan.chainId), `chain id ${plan.chainId}${cid.result !== undefined && Number(cid.result) !== Number(plan.chainId) ? `: the RPC is chain ${Number(cid.result)}` : cid.lost ? `: ${cid.lost}` : ''}`);

  for (const e of plan.receipts) {
    const tag = `${e.step} ${short(e.hash)} ${e.label}`;
    const r = await call('eth_getTransactionReceipt', [e.hash]);
    const d = r.lost ? [r.lost] : r.error ? [`RPC error: ${r.error.message}`] : receiptDiffs(e, r.result);
    say(!d.length, `receipt  ${tag}: ${d.length ? d.join('; ') : `${e.status}, block ${e.block}, gas ${e.gasUsed}${e.contract ? `, contract ${e.contract}` : ''}`}`);
    if (e.status !== 'reverted') continue;
    const t = await call('eth_getTransactionByHash', [e.hash]);
    if (!t.result) { say(false, `refusal  ${tag}: the transaction itself was not returned${t.lost ? ` (${t.lost})` : ''}`); continue; }
    const tx = t.result;
    const replay = await call('eth_call', [{ from: tx.from, to: tx.to, data: tx.input, value: tx.value, gas: tx.gas }, hexBlock(e.block - 1)]);
    if (replay.lost) { say(false, `refusal  ${tag}: ${replay.lost}`); continue; }
    if (!replay.error) { say(false, `refusal  ${tag}: the replay at block ${e.block - 1} did not revert`); continue; }
    const dec = decodeRevert(revertData(replay.error), abis);
    const diff = errorDiff(e.error, dec);
    const shown = errOf({ error: dec });
    say(!diff, `refusal  ${tag}: ${diff || `replayed at block ${e.block - 1}, reverts ${shown.name}(${shown.args.join(', ')})${dec.inner ? ' inside CallFailed' : ''}`}`);
  }

  for (const b of plan.balances) {
    const r = await call('eth_call', [{ to: plan.token, data: balanceOfData(b.address) }, hexBlock(b.block)]);
    const d = r.lost || (r.error ? `RPC error: ${r.error.message}` : balanceDiff(b, r.result));
    say(!d, `balance  ${b.key} ${b.address} at block ${b.block} (${b.after}): ${d || `${b.expect} tUSD8`}`);
  }
  return { lines, match, mismatch };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const file = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--rpc') || 'runs/aevum.json';
  const url = opt('--rpc') || process.env.AEVUM_RPC_URL || AEVUM_RPC;
  const trail = JSON.parse(readFileSync(file, 'utf8'));
  console.log(`Re-checking ${file} (${trail.steps.length} transactions, ${(trail.states || []).length} balance snapshots) against ${url}, read-only.`);
  const { match, mismatch } = await verifyRun(trail, { rpc: rpcClient(url), abis: loadAbis(), log: (l) => console.log(l) });
  console.log(`\n${mismatch ? 'MISMATCH' : 'ALL MATCH'}: ${match} of ${match + mismatch} checks match the chain${mismatch ? `; ${mismatch} do not (see the lines above)` : ''}.`);
  process.exit(mismatch ? 1 : 0);
}
