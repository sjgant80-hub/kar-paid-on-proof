// What citing saves at release: re-measured on the local EVM and compared with the committed receipt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artifacts } from './helpers.mjs';
import { loadJob } from '../lib/setup.mjs';
import { measureReleaseSaving } from '../lib/release-saving.mjs';

test('sending only the cited documents saves calldata and gas, and the receipt is what the code measures today', async () => {
  const fresh = await measureReleaseSaving(await artifacts(), loadJob());
  assert.equal(fresh.simulated, true);
  assert.equal(fresh.documents, 3);
  assert.equal(fresh.everyDocumentInFull.status, 'success');
  assert.equal(fresh.onlyCitedInFull.status, 'success');
  assert.ok(fresh.cited.length < fresh.documents);
  assert.ok(fresh.saved.calldataBytes > 0);
  assert.ok(fresh.saved.gas > 0);
  const committed = JSON.parse(readFileSync('receipts/release-saving.json', 'utf8'));
  assert.deepEqual(committed, JSON.parse(JSON.stringify(fresh)), 'receipts/release-saving.json is stale: run node tools/release-saving.mjs');
});
