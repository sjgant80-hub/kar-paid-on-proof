#!/usr/bin/env node
// explorer-decodes.mjs — how the explorer itself shows each refusal of the recorded testnet run: for every reverted
// transaction in runs/aevum.json, the revert reason Blockscout decodes (its /api/v2/transactions/<hash> revert_reason),
// written to receipts/aevum-explorer.json with the time it was read. The page then says what the explorer was seen to
// show, instead of predicting it from the ABIs. Read-only, no keys.
//   node tools/explorer-decodes.mjs [--out receipts/aevum-explorer.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** nameOf(revertReason) → the error name in Blockscout's decoded revert reason ("WorkerNotTrusted(uint256 x)" → the name), or null */
export function nameOf(reason) {
  const call = reason && typeof reason === 'object' ? reason.method_call : null;
  const m = typeof call === 'string' ? /^([A-Za-z_]\w*)\(/.exec(call) : null;
  return m ? m[1] : null;
}

/** decodes(trail, fetchJson) → { hash: name | null } for every reverted step, read from the explorer */
export async function decodes(trail, fetchJson) {
  const out = {};
  for (const s of trail.steps.filter((x) => x.status === 'reverted')) {
    let name = null;
    try { name = nameOf((await fetchJson(`${trail.explorer}/api/v2/transactions/${s.hash}`)).revert_reason); } catch { name = null; }
    out[s.hash.toLowerCase()] = name;
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--out'), out = i > 0 ? process.argv[i + 1] : 'receipts/aevum-explorer.json';
  const trail = JSON.parse(readFileSync('runs/aevum.json', 'utf8'));
  const d = await decodes(trail, async (u) => (await fetch(u)).json());
  writeFileSync(out, JSON.stringify({ v: 'kar-explorer-decodes/1', at: new Date().toISOString(), explorer: trail.explorer, started: trail.started, decodes: d }, null, 1) + '\n');
  const named = Object.values(d).filter(Boolean).length;
  console.log(`${out}: the explorer names ${named} of ${Object.keys(d).length} refusals of the recorded run`);
}
