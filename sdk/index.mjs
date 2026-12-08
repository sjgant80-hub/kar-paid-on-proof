// Sovereign Agent Payments SDK — the open-source surface of the Kar trust layer.
//
// Pure kernels (no deps):  verify.mjs (DocDec verifier rule), reader.mjs (copy-only worker),
//                          policy.mjs (session-key wall preview + injection screen), cost.mjs (staff time)
// Chain glue (viem):       hashes that match the contracts byte for byte, EIP-712 typed data for the
//                          session key and the ERC-8004 agent wallet, the ERC-8004 registration file,
//                          and the Aevum testnet network config.
// The contracts as calls:  client.mjs ('kar-paid-on-proof/client'), over either chain adapter.

import { keccak256, encodeAbiParameters, stringToBytes, stringToHex, toHex } from 'viem';
import { TAG } from './verify.mjs';

export * from './verify.mjs';
export * from './reader.mjs';
export * from './policy.mjs';
export * from './cost.mjs';

export const AEVUM = {
  id: 44005,
  name: 'QDay Aevum Testnet',
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc-test.qday.info'] } },
  blockExplorers: { default: { name: 'Aevum explorer', url: 'https://explorer-test.qday.info' } },
  testnet: true,
};
export const TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483';
export const TUSD8_DECIMALS = 6;
export const explorerTx = (hash) => `${AEVUM.blockExplorers.default.url}/tx/${hash}`;
export const explorerAddress = (addr) => `${AEVUM.blockExplorers.default.url}/address/${addr}`;

const CLAIMS = {
  type: 'tuple[]',
  components: [
    { name: 'doc', type: 'uint32' },
    { name: 'start', type: 'uint32' },
    { name: 'end', type: 'uint32' },
  ],
};

export const docHash = (text) => keccak256(stringToBytes(text));
export const questionHash = (question) => keccak256(stringToBytes(question));

export const docHashes = (texts) => texts.map(docHash);

// FulfilmentGate: keccak256(abi.encode(bytes32[] docHashes))
export function sourcesRoot(texts) {
  return keccak256(encodeAbiParameters([{ type: 'bytes32[]' }], [docHashes(texts)]));
}

// The arguments of FulfilmentGate.release(jobId, hashes, docs, answer, claims). Every committed document is
// named by its hash (that rebuilds sourcesRoot); only the documents a claim cites are sent in full, the rest
// as empty bytes, so an uncited document never goes on-chain. { all: true } sends every document in full
// (still accepted by the gate; used only to measure what citing saves).
export function releaseArgs(jobId, texts, answer, claims, { all = false } = {}) {
  const cited = new Set(claims.map((c) => Number(c.doc)));
  return [
    BigInt(jobId),
    docHashes(texts),
    texts.map((t, i) => (all || cited.has(i) ? stringToHex(t) : '0x')),
    stringToHex(answer),
    claims.map((c) => ({ doc: c.doc, start: c.start, end: c.end })),
  ];
}

// FulfilmentGate.deliverableHashOf: keccak256(abi.encode(questionHash, sourcesRoot, keccak256(answer), claims)).
// sources: the committed documents (their texts), or their sourcesRoot (a 0x bytes32, as getJob returns it). The
// hash names the sources the answer was judged against, so a PASS on other sources cannot release this job.
export function deliverableHash(question, sources, answer, claims) {
  const root = Array.isArray(sources) ? sourcesRoot(sources) : sources;
  return keccak256(
    encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, CLAIMS],
      [questionHash(question), root, keccak256(stringToBytes(answer)), claims.map((c) => ({ doc: c.doc, start: c.start, end: c.end }))],
    ),
  );
}

// FulfilmentGate.requestHashOf: keccak256(abi.encode(chainid, gate, jobId, deliverableHash))
export function requestHash(chainId, gate, jobId, dHash) {
  return keccak256(
    encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }],
      [BigInt(chainId), gate, BigInt(jobId), dHash],
    ),
  );
}

// A hash of the verifier's report (its full text goes in responseURI).
export function reportHash(report) {
  return keccak256(stringToBytes(JSON.stringify(report)));
}

// The arguments of ValidationRegistry.validationResponse for a verdict on a gate deliverable. responseHash is
// the deliverable hash itself, PASS or FAIL: the gate counts a verdict only when it names the deliverable it
// judged, so a request nobody has answered (responseHash 0) can never release or refund.
export function verdictArgs({ requestHash: rHash, response, report, deliverableHash: dHash }) {
  return [rHash, response, dataURI(report), dHash, TAG];
}

export function sessionActionTypedData({ chainId, account, kind, target, amount, data = '0x', nonce, deadline }) {
  return {
    domain: { name: 'KarAgentAccount', version: '1', chainId: Number(chainId), verifyingContract: account },
    types: {
      SessionAction: [
        { name: 'kind', type: 'uint8' },
        { name: 'target', type: 'address' },
        { name: 'amount', type: 'uint256' },
        { name: 'dataHash', type: 'bytes32' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'SessionAction',
    message: { kind, target, amount: BigInt(amount), dataHash: keccak256(data), nonce: BigInt(nonce), deadline: BigInt(deadline) },
  };
}

export function agentWalletTypedData({ chainId, registry, agentId, newWallet, owner, deadline }) {
  return {
    domain: { name: 'ERC8004IdentityRegistry', version: '1', chainId: Number(chainId), verifyingContract: registry },
    types: {
      AgentWalletSet: [
        { name: 'agentId', type: 'uint256' },
        { name: 'newWallet', type: 'address' },
        { name: 'owner', type: 'address' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'AgentWalletSet',
    message: { agentId: BigInt(agentId), newWallet, owner, deadline: BigInt(deadline) },
  };
}

// ERC-8004 registration-v1 file. `registrations` names the agent's own (registry, id), so a reader can
// check the file and the chain agree.
export function registrationFile({ name, description, services = [], agentId, chainId, registry, supportedTrust = ['validation'] }) {
  const file = {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name,
    description,
    image: '',
    services,
    x402Support: false,
    active: true,
    registrations: agentId == null ? [] : [{ agentId: Number(agentId), agentRegistry: `eip155:${chainId}:${registry}` }],
    supportedTrust,
  };
  return file;
}

export function dataURI(json) {
  const b64 = typeof Buffer !== 'undefined'
    ? Buffer.from(JSON.stringify(json), 'utf8').toString('base64')
    : btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(json))));
  return 'data:application/json;base64,' + b64;
}

export const units = (n) => BigInt(Math.round(Number(n) * 10 ** TUSD8_DECIMALS));
export const fmt = (v) => (Number(v) / 10 ** TUSD8_DECIMALS).toFixed(2);
export { toHex };
