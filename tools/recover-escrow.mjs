#!/usr/bin/env node
// recover-escrow.mjs — bring the tUSD8 that earlier testnet runs left in their own AgentAccounts back to the
// principal, before a new run needs it (a run funds its fresh account with the 2.00 session cap).
//
//   node tools/recover-escrow.mjs --dry-run   read-only: reads every runs/aevum*.json record's AgentAccount, its owner
//                                             and its tUSD8, and simulates each recovery call (eth_call from the
//                                             principal). Sends nothing, writes nothing. Needs only the principal's
//                                             address: from the key in the env / keys file, or --principal 0x…
//   node tools/recover-escrow.mjs             the same dry run first; then, only if every call simulates clean, the
//                                             principal's execute(tUSD8, 0, transfer(principal, balance)) on each
//                                             account it owns that holds tUSD8. Writes receipts/aevum-recover-<time>.json.
// Only accounts whose owner() is the principal are touched; every other one is listed as skipped, with why.
// Exit 0 when done (or nothing to do), 1 on any problem (nothing more is sent after it), 2 with no principal.
// The key is never printed or written; only addresses and transaction hashes are.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getAddress, encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { TUSD8, fmt } from '../sdk/index.mjs';
import { loadArtifacts } from '../lib/setup.mjs';
import { createRpcChain } from '../lib/chain-rpc.mjs';
import { planRecovery, runRecovery } from '../lib/recover-escrow.mjs';

// every committed testnet record: runs/aevum.json, its archives, and any kept partial trail
export function loadRecords(dir = 'runs') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^aevum(-.*)?\.json$/.test(f)).sort()
    .map((f) => ({ file: `${dir}/${f}`, trail: JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) }));
}

function principalKey() {
  if (process.env.KAR_PRINCIPAL_KEY) return process.env.KAR_PRINCIPAL_KEY;
  const file = process.env.KAR_KEYS_FILE || '.env.aevum';
  if (!existsSync(file)) return null;
  const m = readFileSync(file, 'utf8').match(/^\s*KAR_PRINCIPAL_KEY\s*=\s*(0x[0-9a-fA-F]{64})\s*$/m);
  return m ? m[1] : null;
}

export function describe(plan) {
  const lines = [`principal ${plan.principal}; ${plan.items.length} earlier AgentAccount(s) in the records`];
  for (const i of plan.items) {
    lines.push(`  ${i.action === 'recover' ? 'RECOVER' : 'skip   '} ${i.account} (${i.files.join(', ')}): owner ${i.owner ?? '?'}, holds ${i.balance === null ? '?' : fmt(i.balance)} tUSD8: ${i.why}`);
  }
  lines.push(`  total to bring back: ${fmt(plan.total)} tUSD8`);
  return lines;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const dryOnly = args.includes('--dry-run');
  const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const pk = principalKey();
  const key = dryOnly ? null : pk;
  const given = opt('--principal');
  const principal = given ? getAddress(given) : pk ? privateKeyToAccount(pk).address : null;
  if (!principal) {
    console.error('no principal: set KAR_PRINCIPAL_KEY (env or keys file) or pass --principal 0x… for a dry run');
    process.exit(2);
  }
  if (!dryOnly && !key) {
    console.error('no KAR_PRINCIPAL_KEY in the env or the keys file: a dry run needs only --principal, a recovery needs the key');
    process.exit(2);
  }
  const art = loadArtifacts();
  const chain = createRpcChain({ rpcUrl: process.env.AEVUM_RPC_URL || undefined, abis: Object.values(art).map((a) => a.abi) });
  const records = loadRecords();
  const plan = await planRecovery({ chain, art, token: TUSD8, principal, records });
  console.log('recover earlier escrow · dry run (read-only):');
  for (const l of describe(plan)) console.log(l);
  // the dry run of each call: an eth_call of the very execute the principal would send
  const simulate = async (item) => {
    await chain.pub.call({ account: principal, to: item.account, data: encodeFunctionData({ abi: art.AgentAccount.abi, functionName: 'execute', args: item.call.args }) });
  };
  let simulated = true;
  for (const item of plan.items.filter((i) => i.action === 'recover')) {
    try {
      await simulate(item);
      console.log(`  simulated ${item.account}: execute(tUSD8, 0, transfer(principal, ${fmt(item.balance)})) would succeed`);
    } catch (e) {
      simulated = false;
      console.error(`  simulated ${item.account}: WOULD FAIL (${String(e.shortMessage || e.message).slice(0, 200)})`);
    }
  }
  const unread = plan.items.filter((i) => i.owner === null);
  if (!simulated || unread.length) {
    console.error(`DRY RUN FOUND A PROBLEM${unread.length ? `: ${unread.length} account(s) could not be read` : ''}: nothing was sent`);
    process.exit(1);
  }
  if (dryOnly) {
    console.log(plan.total > 0n ? `dry run clean: ${fmt(plan.total)} tUSD8 would come back (nothing was sent)` : 'dry run clean: nothing to bring back (nothing was sent)');
    process.exit(0);
  }
  if (plan.total === 0n) {
    console.log('nothing to bring back: nothing sent');
    process.exit(0);
  }
  const receipt = { at: new Date().toISOString(), network: chain.name, chainId: chain.chainId, principal, token: TUSD8,
    plan: plan.items.map((i) => ({ account: i.account, files: i.files, owner: i.owner, balance: i.balance === null ? null : fmt(i.balance), action: i.action, why: i.why })) };
  try {
    receipt.results = await runRecovery({ chain, art, key, plan, simulate, log: (l) => console.log(l) });
    receipt.ok = receipt.results.every((r) => r.action === 'skip' || r.ok);
  } catch (e) {
    receipt.results = e.results ?? [];
    receipt.ok = false;
    receipt.error = String(e.message || e);
  }
  mkdirSync('receipts', { recursive: true });
  const out = `receipts/aevum-recover-${receipt.at.replace(/[:.]/g, '-')}.json`;
  writeFileSync(out, JSON.stringify(receipt, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 1) + '\n');
  console.log(`${receipt.ok ? 'recovered' : 'RECOVERY FAILED'}: ${receipt.results.filter((r) => r.action === 'recovered').map((r) => `${r.amount} from ${r.account} (${r.hash})`).join('; ') || 'nothing'} -> ${out}`);
  process.exit(receipt.ok ? 0 : 1);
}
