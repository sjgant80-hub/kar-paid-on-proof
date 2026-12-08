// recover-escrow.mjs — before a new testnet run, bring back the tUSD8 that earlier runs left in their own
// AgentAccounts. Each run deploys a fresh account and funds it with the session cap; what the run did not spend
// (the refunded job's 1.00) stays in that account, which only its owner can move. So the principal, if it owns
// the account, calls the account's owner-only execute(token, 0, transfer(principal, balance)) and the tUSD8
// comes home. Nothing else is touched: an account whose owner is not the principal, or that holds nothing, is
// skipped and said so.
//
// Works on either chain adapter (lib/chain-rpc.mjs, lib/chain-local.mjs): chain.read and chain.send only. The
// key is passed to the adapter to sign and is never kept, printed or written here.
import { encodeFunctionData, getAddress } from 'viem';
import { fmt } from '../sdk/index.mjs';

// [{ file, trail }]  ->  [{ account, files: [...] }]: each earlier run's AgentAccount once, with the records naming it
export function accountsInRecords(records) {
  const byAddr = new Map();
  for (const { file, trail } of records) {
    const a = trail && trail.contracts && trail.contracts.AgentAccount;
    if (typeof a !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(a)) continue;
    const key = a.toLowerCase();
    if (!byAddr.has(key)) byAddr.set(key, { account: getAddress(a), files: [] });
    byAddr.get(key).files.push(file);
  }
  return [...byAddr.values()];
}

// The ERC-20 transfer the account is told to make, and the owner's execute call that makes it.
export function recoveryCall(token, principal, amount) {
  const transfer = encodeFunctionData({
    abi: [{ type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [{ type: 'bool' }] }],
    functionName: 'transfer', args: [principal, amount],
  });
  return { args: [token, 0n, transfer], transfer };
}

// Read-only: what each account holds and who owns it, and what would be done.
export async function planRecovery({ chain, art, token, principal, records }) {
  const P = getAddress(principal);
  const items = [];
  for (const { account, files } of accountsInRecords(records)) {
    const item = { account, files, owner: null, balance: null, action: 'skip', why: '' };
    try {
      item.owner = getAddress(await chain.read(account, art.AgentAccount.abi, 'owner', []));
      item.balance = await chain.read(token, art.MockUSD8.abi, 'balanceOf', [account]);
    } catch (e) {
      item.why = `could not read it: ${String(e.message).split('\n')[0].slice(0, 160)}`;
      items.push(item);
      continue;
    }
    if (item.owner !== P) item.why = `its owner is ${item.owner}, not the principal`;
    else if (item.balance === 0n) item.why = 'it holds no tUSD8';
    else {
      item.action = 'recover';
      item.why = `move ${fmt(item.balance)} tUSD8 back to the principal with the owner's execute`;
      item.call = recoveryCall(token, P, item.balance);
    }
    items.push(item);
  }
  const total = items.filter((i) => i.action === 'recover').reduce((s, i) => s + i.balance, 0n);
  return { principal: P, token, items, total };
}

// Send what the plan says. simulate(item) (optional) is the dry run of each call (on Aevum: an eth_call from the
// principal); it must not throw, or nothing more is sent. Each sent call is checked: the account must end at 0
// and the principal must gain exactly the amount.
export async function runRecovery({ chain, art, key, plan, simulate, log = () => {} }) {
  const results = [];
  for (const item of plan.items) {
    if (item.action !== 'recover') {
      log(`skip ${item.account}: ${item.why}`);
      results.push({ account: item.account, action: 'skip', why: item.why });
      continue;
    }
    if (simulate) await simulate(item);
    const before = await chain.read(plan.token, art.MockUSD8.abi, 'balanceOf', [plan.principal]);
    const res = await chain.send(key, item.account, art.AgentAccount.abi, 'execute', item.call.args);
    const left = await chain.read(plan.token, art.MockUSD8.abi, 'balanceOf', [item.account]);
    const after = await chain.read(plan.token, art.MockUSD8.abi, 'balanceOf', [plan.principal]);
    const ok = res.status === 'success' && left === 0n && after - before === item.balance;
    log(`${ok ? '✓' : '✗'} recovered ${fmt(item.balance)} tUSD8 from ${item.account} to the principal  ${res.hash}`);
    results.push({ account: item.account, action: 'recovered', amount: fmt(item.balance), hash: res.hash, block: res.block, status: res.status,
      accountAfter: fmt(left), principalBefore: fmt(before), principalAfter: fmt(after), ok });
    if (!ok) throw Object.assign(new Error(`recovery from ${item.account} did not land as planned (${res.status}, account left ${fmt(left)})`), { results });
  }
  return results;
}
