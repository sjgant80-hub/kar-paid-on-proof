// loaders.mjs — the committed files the page and the documents are written from, read the same way by
// tools/build-page.mjs and tools/fill-submission.mjs (a module of its own, so neither has to import the other).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { toFunctionSelector } from 'viem';
import { contractFacts } from '../page/render.mjs';

const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));

// earlier Aevum runs kept in the repository as history (runs/aevum-YYYY-MM-DD.json), oldest first, each with the
// name of the file it is kept in
export function loadHistory(dir = 'runs') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^aevum-\d{4}-\d{2}-\d{2}(?:T[\dTZ-]+)?\.json$/.test(f)).sort().map((f) => ({ ...readJSON(`${dir}/${f}`), file: f }));
}
export const FACT_CONTRACTS = ['AgentAccount', 'FulfilmentGate', 'Fallmarket', 'ValidationRegistry', 'AgentIdentityRegistry'];
// what the contracts in this repository can do, read from their compiled ABIs, with each custom error's selector
export function loadFacts() {
  const abi = (n) => (existsSync(`artifacts/${n}.json`) ? readJSON(`artifacts/${n}.json`).abi : []);
  const facts = contractFacts(Object.fromEntries(FACT_CONTRACTS.map((n) => [n, abi(n)])));
  facts.selectors = Object.fromEntries(Object.entries(facts.errors).map(([n, sig]) => [n, toFunctionSelector(sig)]));
  // how the explorer itself showed each refusal (tools/explorer-decodes.mjs), only when it was read for the run shown
  const seen = existsSync('receipts/aevum-explorer.json') ? readJSON('receipts/aevum-explorer.json') : null;
  const run = existsSync('runs/aevum.json') ? readJSON('runs/aevum.json') : null;
  if (seen && run && seen.started === run.started) { facts.explorer = seen.decodes || {}; facts.explorerAt = seen.at; }
  // the owner's recovery of earlier runs' escrow made just before the run shown (tools/recover-escrow.mjs receipts)
  const recs = existsSync('receipts') ? readdirSync('receipts').filter((f) => /^aevum-recover-.+\.json$/.test(f)).sort().map((f) => readJSON(`receipts/${f}`)) : [];
  const before = run ? recs.filter((r) => r && r.ok && r.at <= run.started && String(r.principal).toLowerCase() === String((run.roles || {}).principal).toLowerCase()).pop() : null;
  if (before) facts.recovery = (before.results || []).filter((x) => x && x.ok && x.action === 'recovered');
  return facts;
}

