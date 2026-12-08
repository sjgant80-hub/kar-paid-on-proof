// decode.mjs — what a chain returns, turned into names: events and custom errors decoded against the ABIs,
// and the account's CallFailed(bytes reason) opened up to the error of the contract that really refused.
// Pure (viem only, no I/O) and never throws. Shared by both chain adapters (lib/chain-local.mjs,
// lib/chain-rpc.mjs) and the client (sdk/client.mjs), so all three name a refusal the same way.

import { decodeErrorResult, parseEventLogs } from 'viem';

// logs: [{ address, topics, data }]  ->  [{ name, address, args }]. Logs no ABI knows are dropped.
export function decodeLogs(abi, logs) {
  try {
    return parseEventLogs({ abi, logs, strict: false }).map((l) => ({ name: l.eventName, address: l.address, args: l.args }));
  } catch {
    return [];
  }
}

// revert bytes  ->  { name, args }. No bytes is EmptyRevert; bytes no ABI knows are UnknownRevert (raw bytes kept).
export function decodeRevert(abi, data) {
  if (!data || data === '0x') return { name: 'EmptyRevert', args: [] };
  try {
    const e = decodeErrorResult({ abi, data });
    return { name: e.errorName, args: e.args ?? [] };
  } catch {
    return { name: 'UnknownRevert', args: [data] };
  }
}

// A session key's KIND_CALL that its target refuses comes back in one of two shapes, and both read the same:
//   - the current AgentAccount re-raises the target's revert data unchanged, so the error already IS the
//     target's own (e.g. the gate's ValidatorNotTrusted or WorkerNotTrusted): it passes through as it is;
//   - the AgentAccount deployed before that (the first two Aevum runs) wrapped it as CallFailed(bytes reason):
//     the reason is decoded, so the caller sees what refused the call, and the wrapper is kept in `via`.
// A CallFailed whose reason is empty (a target that reverted with no data; the only CallFailed the current
// account raises from a session call), anything else, or bytes no ABI knows, pass through unchanged.
export function unwrapCallFailed(error, abi) {
  try {
    if (!error || error.name !== 'CallFailed' || !Array.isArray(error.args) || typeof error.args[0] !== 'string') return error;
    const inner = decodeErrorResult({ abi, data: error.args[0] });
    return { name: inner.errorName, args: inner.args ?? [], via: { name: 'CallFailed', args: error.args } };
  } catch {
    return error;
  }
}

// The revert bytes inside a thrown error, read from its structured fields only: viem nests them in
// e.cause...data (or .data.data). Never from the message text, where a failed HTTP request also prints the
// calldata it sent, so a network failure is never mistaken for a revert. null when there are none.
export function revertDataOf(e) {
  try {
    let cur = e;
    for (let i = 0; i < 8 && cur; i++) {
      const d = cur.data?.data ?? cur.data;
      if (typeof d === 'string' && /^0x[0-9a-fA-F]{8}/.test(d)) return d;
      cur = cur.cause;
    }
    return null;
  } catch {
    return null;
  }
}

// A thrown read  ->  its decoded revert, or null when it is not a revert (a network failure, a bad argument).
// The local adapter attaches the decoded revert as e.revert; an RPC error carries the raw bytes.
export function revertOf(e, abi) {
  try {
    if (e && e.revert && typeof e.revert.name === 'string') return e.revert;
    const raw = revertDataOf(e);
    return raw === null ? null : decodeRevert(abi, raw);
  } catch {
    return null;
  }
}

// JSON.stringify replacer for chain values (bigint -> decimal string).
export function replacer(_k, v) {
  return typeof v === 'bigint' ? v.toString() : v;
}

// A refused call, as a plain Error: .errorName and .args are the contract's custom error, .via is the account's
// CallFailed wrapper when an earlier account wrapped a refusal from inside a session key's call (the current one
// re-raises the target's error as it is, so .via is null), .hash is the reverted transaction
// (null for a read). The message names the error and its arguments; it never carries a key.
export class ContractRevert extends Error {
  constructor(fn, error, { hash = null, block = null } = {}) {
    const e = error && typeof error.name === 'string' ? error : { name: 'UnknownRevert', args: [] };
    const args = Array.isArray(e.args) ? e.args : [];
    const shown = args.map((a) => (typeof a === 'string' || typeof a === 'bigint' ? String(a) : JSON.stringify(a, replacer))).join(', ');
    super(`${fn} reverted: ${e.name}(${shown})${e.via ? ` inside ${e.via.name}` : ''}${hash ? ` in ${hash}` : ''}`);
    this.name = 'ContractRevert';
    this.fn = fn;
    this.errorName = e.name;
    this.args = args;
    this.via = e.via ?? null;
    this.hash = hash;
    this.block = block;
  }
}
