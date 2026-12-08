// archive.mjs — before a new testnet run overwrites the record, keep the old one as history.
// runs/aevum.json is copied to runs/aevum-<day it started>.json (the first run: runs/aevum-2026-12-08.json), and
// the receipts that belong to it (receipts/aevum-verify.json, receipts/aevum-dryrun.json) to the same suffix.
// Nothing is copied once that run is archived, and an existing archive file is never overwritten. If the day's
// name is taken by a different run (two runs on one day), the suffix is the run's full start time instead.
import { existsSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const RECEIPTS = [['receipts', 'aevum-verify.json', 'aevum-verify'], ['receipts', 'aevum-dryrun.json', 'aevum-dryrun']];

export function archivePlan(root = '.') {
  const run = join(root, 'runs', 'aevum.json');
  if (!existsSync(run)) return { started: null, archived: false, files: [] };
  const started = JSON.parse(readFileSync(run, 'utf8')).started;
  if (typeof started !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(started)) throw new Error('runs/aevum.json has no start time: cannot name its archive');
  const same = (a, b) => existsSync(a) && readFileSync(a).equals(readFileSync(b));
  const suffixes = [started.slice(0, 10), started.replace(/[:.]/g, '-')];
  const done = suffixes.find((x) => same(join(root, 'runs', `aevum-${x}.json`), run));
  if (done) return { started, archived: true, files: [{ from: run, to: join(root, 'runs', `aevum-${done}.json`), action: 'already archived' }] };
  const suffix = suffixes.find((x) => !existsSync(join(root, 'runs', `aevum-${x}.json`)));
  if (!suffix) throw new Error(`both archive names for the run started ${started} are taken by other content: not overwriting either`);
  const files = [{ from: run, to: join(root, 'runs', `aevum-${suffix}.json`), action: 'copy' }];
  for (const [d, f, base] of RECEIPTS) {
    const from = join(root, d, f);
    if (!existsSync(from)) continue;
    const to = join(root, d, `${base}-${suffix}.json`);
    files.push({ from, to, action: existsSync(to) ? (same(to, from) ? 'already archived' : 'keep (archive exists, never overwritten)') : 'copy' });
  }
  return { started, archived: false, files };
}

export function archivePrevious(root = '.') {
  const plan = archivePlan(root);
  for (const f of plan.files) if (f.action === 'copy') copyFileSync(f.from, f.to);
  return plan;
}
