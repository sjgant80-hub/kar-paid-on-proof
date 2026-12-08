// release-saving.mjs — what citing saves at release, measured, not estimated (SIMULATED: local Shanghai EVM,
// the same bytecode as artifacts/). One job on the demo fixture's documents, PASSed by its validator, released
// two ways on two identical fresh chains: once with every committed document sent in full, once with only
// the cited documents in full and the rest named by their hash. Both are accepted by the gate; the second is
// what the SDK (releaseArgs) and the flow send. Same chain state, same job id, so the gas difference is the
// documents alone.
import { encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createLocalChain } from './chain-local.mjs';
import { LOCAL_KEYS } from './keys.mjs';
import { readAnswer, sourcesRoot, questionHash, deliverableHash, requestHash, releaseArgs, verdictArgs, units } from '../sdk/index.mjs';

async function releaseOnce(art, job, all) {
  const K = LOCAL_KEYS;
  const at = (k) => privateKeyToAccount(k).address;
  const chain = await createLocalChain({ abis: Object.values(art).map((a) => a.abi), fund: [K.principal, K.worker, K.validator], startTime: 1_800_000_000 });
  const dep = async (n, args = []) => (await chain.deploy(K.principal, art[n], args)).address;
  const send = (k, to, n, fn, args) => chain.send(k, to, art[n].abi, fn, args);
  const token = await dep('MockUSD8');
  const identity = await dep('AgentIdentityRegistry');
  const validation = await dep('ValidationRegistry', [identity]);
  const market = await dep('Fallmarket', [identity, validation]);
  const gate = await dep('FulfilmentGate', [token, identity, validation, market]);
  await send(K.principal, token, 'MockUSD8', 'mint', [at(K.principal), units(10)]);
  await send(K.principal, identity, 'AgentIdentityRegistry', 'register', ['data:buyer']);
  await send(K.worker, identity, 'AgentIdentityRegistry', 'register', ['data:worker']);
  await send(K.worker, market, 'Fallmarket', 'list', [2n, at(K.validator), units(job.price), (await chain.time()) + 86400n, 'data:terms']);
  await send(K.principal, token, 'MockUSD8', 'approve', [gate, units(job.price)]);
  const sources = job.sources.map((s) => s.text);
  await send(K.principal, gate, 'FulfilmentGate', 'openJob', [1n, 1n, questionHash(job.question), sourcesRoot(sources), (await chain.time()) + 86400n]);
  const d = readAnswer(job.question, sources);
  const claims = d.claims.map((c) => ({ doc: c.doc, start: c.start, end: c.end }));
  const dh = deliverableHash(job.question, sources, d.answer, claims);
  const rh = requestHash(chain.chainId, gate, 1n, dh);
  await send(K.worker, gate, 'FulfilmentGate', 'submit', [1n, dh, 'data:deliverable']);
  await send(K.worker, validation, 'ValidationRegistry', 'validationRequest', [at(K.validator), 2n, 'data:request', rh]);
  await send(K.validator, validation, 'ValidationRegistry', 'validationResponse', verdictArgs({ requestHash: rh, response: 100, report: { verdict: 'PASS' }, deliverableHash: dh }));
  const args = releaseArgs(1n, sources, d.answer, claims, { all });
  const r = await send(K.principal, gate, 'FulfilmentGate', 'release', args);
  const calldataBytes = (encodeFunctionData({ abi: art.FulfilmentGate.abi, functionName: 'release', args }).length - 2) / 2;
  const cited = [...new Set(claims.map((c) => c.doc))].sort((a, b) => a - b);
  return { status: r.status, gasUsed: Number(r.gasUsed), calldataBytes, cited, documentBytes: sources.map((t) => Buffer.byteLength(t, 'utf8')) };
}

export async function measureReleaseSaving(art, job) {
  const every = await releaseOnce(art, job, true);
  const cited = await releaseOnce(art, job, false);
  return {
    simulated: true,
    what: 'FulfilmentGate.release on one PASSed job of the demo fixture, local Shanghai EVM, same bytecode as artifacts/: every document sent in full vs only the cited ones',
    documents: every.documentBytes.length,
    documentBytes: every.documentBytes,
    cited: cited.cited,
    everyDocumentInFull: { calldataBytes: every.calldataBytes, gasUsed: every.gasUsed, status: every.status },
    onlyCitedInFull: { calldataBytes: cited.calldataBytes, gasUsed: cited.gasUsed, status: cited.status },
    saved: {
      calldataBytes: every.calldataBytes - cited.calldataBytes,
      gas: every.gasUsed - cited.gasUsed,
      calldataPercent: Math.round((1000 * (every.calldataBytes - cited.calldataBytes)) / every.calldataBytes) / 10,
      gasPercent: Math.round((1000 * (every.gasUsed - cited.gasUsed)) / every.gasUsed) / 10,
    },
  };
}
