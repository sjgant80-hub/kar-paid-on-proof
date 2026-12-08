#!/usr/bin/env node
// release-saving.mjs — measure what sending only the cited documents saves at release and write
// receipts/release-saving.json (SIMULATED, local EVM; test/saving.test.mjs re-measures and compares).
//   node tools/release-saving.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { loadArtifacts, loadJob } from '../lib/setup.mjs';
import { measureReleaseSaving } from '../lib/release-saving.mjs';

const r = await measureReleaseSaving(loadArtifacts(), loadJob());
mkdirSync('receipts', { recursive: true });
writeFileSync('receipts/release-saving.json', JSON.stringify(r, null, 1) + '\n');
console.log(`SIMULATED release of a ${r.documents}-document job citing document ${r.cited.join(', ')}: every document in full ${r.everyDocumentInFull.calldataBytes} calldata bytes / ${r.everyDocumentInFull.gasUsed} gas; only the cited ${r.onlyCitedInFull.calldataBytes} bytes / ${r.onlyCitedInFull.gasUsed} gas; saved ${r.saved.calldataBytes} bytes (${r.saved.calldataPercent}%) and ${r.saved.gas} gas (${r.saved.gasPercent}%) -> receipts/release-saving.json`);
