// Before a second testnet run overwrites the record, the first one is kept as history, never overwritten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archivePlan, archivePrevious } from '../lib/archive.mjs';

function sandbox(run, receipts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kpp-archive-'));
  mkdirSync(join(root, 'runs'));
  mkdirSync(join(root, 'receipts'));
  if (run) writeFileSync(join(root, 'runs', 'aevum.json'), JSON.stringify(run));
  for (const [f, v] of Object.entries(receipts)) writeFileSync(join(root, 'receipts', f), JSON.stringify(v));
  return root;
}
const read = (root, ...p) => readFileSync(join(root, ...p), 'utf8');

test('the first run is copied to runs/aevum-<day>.json with its receipts, once', () => {
  const run1 = { started: '2026-12-08T12:15:11.000Z', steps: [1] };
  const root = sandbox(run1, { 'aevum-verify.json': { v: 1 }, 'aevum-dryrun.json': { d: 1 } });
  try {
    const p = archivePrevious(root);
    assert.deepEqual(p.files.map((f) => f.action), ['copy', 'copy', 'copy']);
    assert.equal(read(root, 'runs', 'aevum-2026-12-08.json'), JSON.stringify(run1));
    assert.equal(read(root, 'receipts', 'aevum-verify-2026-12-08.json'), JSON.stringify({ v: 1 }));
    assert.equal(read(root, 'receipts', 'aevum-dryrun-2026-12-08.json'), JSON.stringify({ d: 1 }));
    // a later dry run rewrites its receipt: the run is already archived, so nothing is copied again or overwritten
    writeFileSync(join(root, 'receipts', 'aevum-dryrun.json'), JSON.stringify({ d: 2 }));
    const again = archivePrevious(root);
    assert.equal(again.archived, true);
    assert.deepEqual(again.files.map((f) => f.action), ['already archived']);
    assert.equal(read(root, 'receipts', 'aevum-dryrun-2026-12-08.json'), JSON.stringify({ d: 1 }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an existing archive is never overwritten: a second run on the same day is named by its start time', () => {
  const run2 = { started: '2026-12-08T18:00:00.000Z', steps: [2] };
  const root = sandbox(run2, { 'aevum-verify.json': { v: 2 } });
  try {
    writeFileSync(join(root, 'runs', 'aevum-2026-12-08.json'), 'the first run');
    const p = archivePrevious(root);
    assert.equal(read(root, 'runs', 'aevum-2026-12-08.json'), 'the first run');
    assert.ok(existsSync(join(root, 'runs', 'aevum-2026-12-08T18-00-00-000Z.json')));
    assert.ok(existsSync(join(root, 'receipts', 'aevum-verify-2026-12-08T18-00-00-000Z.json')));
    assert.equal(p.files.length, 2);
    writeFileSync(join(root, 'runs', 'aevum-2026-12-08T18-00-00-000Z.json'), 'something else');
    writeFileSync(join(root, 'runs', 'aevum.json'), JSON.stringify({ ...run2, steps: [3] }));
    assert.throws(() => archivePlan(root), /not overwriting/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('no earlier run, nothing to archive; a run with no start time is refused', () => {
  const empty = sandbox(null);
  const bad = sandbox({ steps: [] });
  try {
    assert.deepEqual(archivePlan(empty), { started: null, archived: false, files: [] });
    assert.throws(() => archivePlan(bad), /no start time/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
    rmSync(bad, { recursive: true, force: true });
  }
});

test('the first testnet record is kept as runs/aevum-2026-12-08.json; a later record of the same day would be kept under its full start time', () => {
  const index = JSON.parse(readFileSync('runs/index.json', 'utf8'));
  if (!index.aevum) return;
  const first = JSON.parse(readFileSync('runs/aevum-2026-12-08.json', 'utf8'));
  assert.equal(first.steps.length, 30, 'the first run, on the earlier contracts, is kept as it was recorded');
  const p = archivePlan('.');
  if (p.archived) return assert.ok(existsSync(p.files[0].to));
  const started = JSON.parse(readFileSync('runs/aevum.json', 'utf8')).started;
  const want = existsSync(`runs/aevum-${started.slice(0, 10)}.json`) ? `runs/aevum-${started.replace(/[:.]/g, '-')}.json` : `runs/aevum-${started.slice(0, 10)}.json`;
  assert.equal(p.files[0].to.replace(/\\/g, '/'), want);
});
