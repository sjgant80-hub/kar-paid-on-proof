// client.mjs — the five contracts as plain calls, so a third party wires its own agents without rebuilding
// lib/flow.mjs by hand.
//
//   const kar = await connectAevum();          // or connectLocal(), or createClient({ chain, art, contracts })
//   await kar.deploy(ownerKey);                 // your own suite; or pass the addresses of one built from artifacts/
//   const { jobId } = await kar.openJob(sessionKey, relayerKey, { listingId, buyerAgentId, question, sources });
//
// Every write sends ONE transaction through a chain adapter (lib/chain-local.mjs: an in-process Shanghai EVM;
// lib/chain-rpc.mjs: QDay Aevum over HTTPS; or anything with their interface: chainId, send, read, deploy,
// sendValue, time) and resolves to { hash, block, gasUsed, events, event } plus the result it names (agentId,
// listingId, jobId, deliverableHash, requestHash, ...). A refused call rejects with ContractRevert: .errorName
// and .args are the contract's custom error; a session-key call that its TARGET refused names the target's own
// error (the account re-raises it unchanged; an earlier account wrapped it in CallFailed, kept in .via when it
// did); .hash is the reverted transaction.
// A refused write is still sent and mined, the way the flow records its refusals, so on Aevum it spends the gas
// of a reverted call (the RPC adapter caps it at 400,000): preview first (previewSessionAction, the reads).
// Keys are hex private keys passed per call: used to sign, handed to the adapter, never kept here, never logged,
// never put in an error.

import { encodeFunctionData, getAddress, hashTypedData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  TUSD8, TAG, KIND_CALL, sessionActionTypedData, agentWalletTypedData, registrationFile, dataURI, questionHash,
  sourcesRoot, deliverableHash, requestHash, releaseArgs, verdictArgs, verifyDeliverable, checkSessionAction,
} from './index.mjs';
import { unwrapCallFailed, revertOf, ContractRevert } from './decode.mjs';

export * from './index.mjs';
export * from './decode.mjs';

// the artifacts the client needs (MockUSD8's ABI is the ERC-20 surface it uses for tUSD8)
export const CONTRACTS = ['AgentIdentityRegistry', 'ValidationRegistry', 'Fallmarket', 'FulfilmentGate', 'AgentAccount', 'MockUSD8'];
/** RECORD_NAMES: the contract names a run's record uses → the short names the client keeps */
export const RECORD_NAMES = Object.freeze({ AgentIdentityRegistry: 'identity', ValidationRegistry: 'validation', Fallmarket: 'market', FulfilmentGate: 'gate', AgentAccount: 'account', tUSD8: 'token', MockUSD8: 'token' });
export const JOB_STATES =['None', 'Open', 'Submitted', 'Released', 'Refunded'];
// defaults, in seconds; each is overridable per call
export const DEFAULTS = { actionTtl: 600n, sessionTtl: 86400n, listingTtl: 3n * 86400n, jobTtl: 2n * 86400n, walletTtl: 240n };

export const addressOf = (key) => privateKeyToAccount(key).address;
export const abisOf = (art) => Object.values(art).map((a) => a.abi);

// Node: the package's own artifacts/*.json (ABI + the exact bytecode). In a browser, fetch them and pass `art`.
export async function loadArtifacts(names = CONTRACTS) {
  const { readFileSync } = await import('node:fs');
  return Object.fromEntries(names.map((n) => [n, JSON.parse(readFileSync(new URL(`../artifacts/${n}.json`, import.meta.url), 'utf8'))]));
}

// QDay Aevum testnet (chain 44005) over HTTPS, legacy transactions; the token defaults to QDay's tUSD8.
export async function connectAevum({ rpcUrl, art, contracts = {} } = {}) {
  const a = art ?? (await loadArtifacts());
  const { createRpcChain } = await import('../lib/chain-rpc.mjs');
  return createClient({ chain: createRpcChain({ rpcUrl, abis: abisOf(a) }), art: a, contracts: { token: TUSD8, ...contracts } });
}

// An in-process Shanghai EVM: no keys of value, no funds, no network. `fund` keys start with 1000 ETH for gas.
// `mint: { to, amount }` deploys a local stand-in for tUSD8 (MockUSD8, anyone may mint) from fund[0] and mints.
// Needs the @ethereumjs packages (optional dependencies, installed by default).
export async function connectLocal({ fund = [], art, contracts = {}, mint, startTime } = {}) {
  const a = art ?? (await loadArtifacts());
  const { createLocalChain } = await import('../lib/chain-local.mjs').catch((e) => {
    throw new Error('connectLocal needs the @ethereumjs packages, optional dependencies of kar-paid-on-proof: install it without --omit=optional', { cause: e });
  });
  const chain = await createLocalChain({ abis: abisOf(a), fund, startTime });
  const kar = createClient({ chain, art: a, contracts });
  if (mint) {
    const t = await chain.deploy(fund[0], a.MockUSD8, []);
    await chain.send(fund[0], t.address, a.MockUSD8.abi, 'mint', [mint.to, mint.amount]);
    kar.contracts.token = t.address;
  }
  return kar;
}

// chain: an adapter. art: { Name: { abi, bytecode } } (loadArtifacts()). contracts: { token, identity,
// validation, market, gate, account } — any may be missing until deploy / deployAccount fills it in.
export function createClient({ chain, art, contracts = {} } = {}) {
  if (!chain || !art) throw new Error('createClient needs { chain, art }: a chain adapter and the artifacts (loadArtifacts())');
  const abi = (name) => art[name].abi;
  const allAbi = Object.values(art).flatMap((a) => a.abi);
  // a run's record names its contracts as the contracts call themselves (runs/aevum.json): those names are taken too
  const c = {};
  for (const [k, v] of Object.entries(contracts)) c[Object.hasOwn(RECORD_NAMES, k) ? RECORD_NAMES[k] : k] = v;
  const need = (name) => {
    if (!c[name]) throw new Error(`no ${name} address: pass contracts.${name} to createClient, or deploy it with this client first`);
    return c[name];
  };
  const accountOf = (account) => account ?? need('account');

  // one transaction; a revert becomes a ContractRevert naming the custom error (CallFailed opened)
  async function send(key, to, name, fn, args, eventName) {
    const res = await chain.send(key, to, abi(name), fn, args, { allowRevert: true });
    if (res.status !== 'success') throw new ContractRevert(fn, unwrapCallFailed(res.error, allAbi), res);
    return { hash: res.hash, block: res.block, gasUsed: res.gasUsed, events: res.events, event: res.events.find((e) => e.name === eventName) ?? null };
  }
  // one eth_call; a revert becomes a ContractRevert (hash null), anything else (the network) is rethrown as it is
  async function read(to, name, fn, args = []) {
    try {
      return await chain.read(to, abi(name), fn, args);
    } catch (e) {
      const r = revertOf(e, allAbi);
      if (r === null) throw e;
      throw new ContractRevert(fn, unwrapCallFailed(r, allAbi));
    }
  }

  // ── setup ────────────────────────────────────────────────────────────────

  // Deploy the four shared contracts (identity, validation, market, gate) against `token`; fills kar.contracts.
  async function deploy(key, { token = c.token } = {}) {
    if (!token) throw new Error('deploy needs the token address (on Aevum: TUSD8)');
    const hashes = {};
    const one = async (name, args) => {
      const r = await chain.deploy(key, art[name], args);
      hashes[name] = r.hash;
      return r.address;
    };
    const identity = await one('AgentIdentityRegistry', []);
    const validation = await one('ValidationRegistry', [identity]);
    const market = await one('Fallmarket', [identity, validation]);
    const gate = await one('FulfilmentGate', [token, identity, validation, market]);
    Object.assign(c, { token, identity, validation, market, gate });
    return { contracts: { ...c }, hashes };
  }

  // Deploy an agent smart account (AgentAccount) owned by `owner` (default: the deploying key); fills kar.contracts.account.
  async function deployAccount(key, { owner = addressOf(key), token = c.token } = {}) {
    if (!token) throw new Error('deployAccount needs the token address (on Aevum: TUSD8)');
    const r = await chain.deploy(key, art.AgentAccount, [owner, token]);
    c.account = r.address;
    return { hash: r.hash, block: r.block, gasUsed: r.gasUsed, account: r.address, owner };
  }

  // Send native gas (tQDAY on Aevum). Default: the adapter's float for one role's whole flow.
  async function sendGas(key, to, amount = chain.gasFloat) {
    const r = await chain.sendValue(key, to, amount);
    if (r.status !== 'success') throw new ContractRevert('sendValue', r.error, r);
    return { hash: r.hash, block: r.block, gasUsed: r.gasUsed, to, amount };
  }

  // Move tokens (tUSD8 base units, 6 decimals: units(1) = 1 tUSD8). Default recipient: the agent account.
  async function fund(key, { to, amount }) {
    const dest = to ?? need('account');
    const r = await send(key, need('token'), 'MockUSD8', 'transfer', [dest, BigInt(amount)]);
    return { ...r, to: dest, balance: await balanceOf(dest) };
  }

  // ── ERC-8004 identity ────────────────────────────────────────────────────

  // Register an agent. { uri } registers that URI as it is; { name, description, services } builds the
  // ERC-8004 registration file naming its own (registry, agentId) and registers it as a data URI. If another
  // agent took the predicted id first, the file is rewritten with the id it got (uriFixedIn: that transaction).
  async function register(key, { uri, name, description = '', services = [], supportedTrust } = {}) {
    const identity = need('identity');
    if (uri !== undefined) {
      const r = await send(key, identity, 'AgentIdentityRegistry', 'register', [uri], 'Registered');
      return { ...r, agentId: r.event.args.agentId, uri };
    }
    const file = (agentId) => dataURI(registrationFile({ name, description, services, agentId, chainId: chain.chainId, registry: identity, supportedTrust }));
    const predicted = (await read(identity, 'AgentIdentityRegistry', 'agentCount')) + 1n;
    const r = await send(key, identity, 'AgentIdentityRegistry', 'register', [file(predicted)], 'Registered');
    const agentId = r.event.args.agentId;
    if (agentId === predicted) return { ...r, agentId, uri: file(predicted) };
    const fixed = await send(key, identity, 'AgentIdentityRegistry', 'setAgentURI', [agentId, file(agentId)], 'URIUpdated');
    return { ...r, agentId, uri: file(agentId), uriFixedIn: fixed.hash };
  }

  // Bind `wallet` (default: the agent account) as the agent's ERC-8004 agentWallet. The proof of control is an
  // EIP-712 signature by signerKey (default: the owner key): for an AgentAccount the registry checks it through
  // ERC-1271, which accepts its owner's signature; for a plain address, sign with that address's own key.
  async function bindAgentWallet(ownerKey, { agentId, wallet, deadline, signerKey } = {}) {
    const identity = need('identity');
    const target = wallet ?? need('account');
    const id = BigInt(agentId);
    const owner = await read(identity, 'AgentIdentityRegistry', 'ownerOf', [id]);
    const dl = deadline ?? (await chain.time()) + DEFAULTS.walletTtl;
    const td = agentWalletTypedData({ chainId: chain.chainId, registry: identity, agentId: id, newWallet: target, owner, deadline: dl });
    const signature = await privateKeyToAccount(signerKey ?? ownerKey).signTypedData(td);
    const r = await send(ownerKey, identity, 'AgentIdentityRegistry', 'setAgentWallet', [id, target, dl, signature], 'MetadataSet');
    return { ...r, agentId: id, wallet: await agentWallet(id) };
  }

  // ── the account: the owner's controls ───────────────────────────────────

  // Give a session key (its address) a cap (token base units), an expiry and a recipient allowlist
  // (default: only the gate). One key, one session, forever: a key is never re-granted.
  async function grantSession(ownerKey, { account, session, cap, expiry, ttl = DEFAULTS.sessionTtl, recipients } = {}) {
    const exp = expiry ?? (await chain.time()) + BigInt(ttl);
    const to = recipients ?? [need('gate')];
    const r = await send(ownerKey, accountOf(account), 'AgentAccount', 'grantSession', [session, BigInt(cap), exp, to], 'SessionGranted');
    return { ...r, session, cap: BigInt(cap), expiry: exp, recipients: to };
  }

  // Trust (or stop trusting) a validator: the gate refuses a job whose listing names a validator the buyer's
  // account does not trust. Only the owner can change the list; a session key cannot.
  async function setTrustedValidator(ownerKey, { account, validator, trusted = true } = {}) {
    const r = await send(ownerKey, accountOf(account), 'AgentAccount', 'setTrustedValidator', [validator, trusted], 'ValidatorTrustSet');
    return { ...r, validator, trusted };
  }

  // Trust (or stop trusting) a worker, by its ERC-8004 agent id: the gate refuses a job whose listing's worker the
  // buyer's account does not trust, even when the listing names a trusted validator. Owner only, like the validators.
  async function setTrustedWorker(ownerKey, { account, workerAgentId, trusted = true } = {}) {
    const id = BigInt(workerAgentId);
    const r = await send(ownerKey, accountOf(account), 'AgentAccount', 'setTrustedWorker', [id, trusted], 'WorkerTrustSet');
    return { ...r, workerAgentId: id, trusted };
  }

  // Revoke a session key: dead at once, for good.
  async function revokeSession(ownerKey, { account, session } = {}) {
    const r = await send(ownerKey, accountOf(account), 'AgentAccount', 'revokeSession', [session], 'SessionRevoked');
    return { ...r, session };
  }

  // ── the account: the agent's session key ────────────────────────────────

  // Sign one scoped action with the session key (no transaction). nonce defaults to the session's current one,
  // deadline to now + 10 minutes. digest is the EIP-712 hash the account recovers the signer from.
  async function signSessionAction(sessionKey, { account, kind, target, amount, data = '0x', nonce, deadline } = {}) {
    const acct = accountOf(account);
    const signer = privateKeyToAccount(sessionKey);
    const n = nonce ?? (await getSession({ account: acct, session: signer.address })).nonce;
    const dl = deadline ?? (await chain.time()) + DEFAULTS.actionTtl;
    const td = sessionActionTypedData({ chainId: chain.chainId, account: acct, kind, target, amount, data, nonce: n, deadline: dl });
    return {
      account: acct, session: signer.address, kind, target, amount: BigInt(amount), data, nonce: BigInt(n), deadline: BigInt(dl),
      digest: hashTypedData(td), signature: await signer.signTypedData(td),
    };
  }

  // Relay a signed action (executeSession). Anyone may relay: the relayer pays the gas, the session key pays nothing.
  async function relaySessionAction(relayerKey, a) {
    return send(relayerKey, a.account, 'AgentAccount', 'executeSession',
      [a.session, a.kind, a.target, a.amount, a.data, a.deadline, a.signature], 'SessionSpent');
  }

  // Sign with the session key, then relay.
  async function sessionAction(sessionKey, relayerKey, action) {
    return relaySessionAction(relayerKey, await signSessionAction(sessionKey, action));
  }

  // Say before sending what the account's wall will do with an action (sdk/policy.mjs, check for check, in the
  // contract's order). ok means the account lets it through; its target can still refuse it inside the call.
  async function previewSessionAction({ account, session, kind, target, amount, data = '0x', deadline } = {}) {
    const acct = accountOf(account);
    const s = await getSession({ account: acct, session });
    const allowed = await isAllowed({ account: acct, session, recipient: target });
    const token = await read(acct, 'AgentAccount', 'token');
    const now = await chain.time();
    return checkSessionAction({ ...s, allowlist: allowed ? [target] : [] },
      { kind, target, amount, dataLength: (data.length - 2) / 2, deadline: deadline ?? now + DEFAULTS.actionTtl, signerOk: true, token }, now);
  }

  // Take a Fallmarket listing through the session key (KIND_CALL to the gate's openJob): escrows the listing
  // price, commits the question and the sources (their hashes; the texts stay with you).
  async function openJob(sessionKey, relayerKey, { account, listingId, buyerAgentId, question, sources, deadline, amount } = {}) {
    const gate = need('gate');
    const price = amount ?? (await getListing(listingId)).price;
    const jobDeadline = deadline ?? (await chain.time()) + DEFAULTS.jobTtl;
    const data = encodeFunctionData({ abi: abi('FulfilmentGate'), functionName: 'openJob',
      args: [BigInt(listingId), BigInt(buyerAgentId), questionHash(question), sourcesRoot(sources), BigInt(jobDeadline)] });
    const r = await sessionAction(sessionKey, relayerKey, { account, kind: KIND_CALL, target: gate, amount: price, data });
    const opened = r.events.find((e) => e.name === 'JobOpened');
    return { ...r, jobId: opened.args.jobId, event: opened, spent: r.event };
  }

  // ── Fallmarket ───────────────────────────────────────────────────────────

  // A worker lists a job: price (token base units), the validator that must sign off, expiry (default 3 days),
  // terms (a URI string as it is, or an object stored as a data URI).
  async function listJob(workerKey, { workerAgentId, validator, price, expiry, ttl = DEFAULTS.listingTtl,
    terms = { service: 'a grounded answer: every word copied from the committed sources, with its byte offsets' } } = {}) {
    const exp = expiry ?? (await chain.time()) + BigInt(ttl);
    const termsURI = typeof terms === 'string' ? terms : dataURI(terms);
    const r = await send(workerKey, need('market'), 'Fallmarket', 'list', [BigInt(workerAgentId), validator, BigInt(price), exp, termsURI], 'Listed');
    return { ...r, listingId: r.event.args.listingId, expiry: exp, termsURI };
  }

  // Anyone may prune a listing that has expired, or whose worker's answered validations average under 60/100.
  async function prune(key, { listingId } = {}) {
    const r = await send(key, need('market'), 'Fallmarket', 'prune', [BigInt(listingId)], 'Delisted');
    return { ...r, reason: r.event.args.reason };
  }

  // ── the gate and the ERC-8004 validation registry ───────────────────────

  // The worker commits its deliverable: the answer and its claims [{ doc, start, end }] (byte offsets). The
  // deliverable hash names the sources the job committed (its sourcesRoot, read from the chain), as the gate
  // rebuilds it at release.
  async function submit(workerKey, { jobId, question, answer, claims, uri } = {}) {
    const job = await getJob(jobId);
    const dHash = deliverableHash(question, job.sourcesRoot, answer, claims);
    const dURI = uri ?? dataURI({ jobId: Number(jobId), question, answer, claims });
    const r = await send(workerKey, need('gate'), 'FulfilmentGate', 'submit', [BigInt(jobId), dHash, dURI], 'DeliverableSubmitted');
    return { ...r, jobId: BigInt(jobId), deliverableHash: dHash, requestHash: r.event.args.requestHash, uri: dURI };
  }

  // The worker asks for validation. validator and workerAgentId default to the job's own (the only ones the gate counts).
  async function requestValidation(workerKey, { jobId, deliverableHash: dHash, uri, validator, workerAgentId } = {}) {
    const gate = need('gate');
    const job = await getJob(jobId);
    const rHash = requestHash(chain.chainId, gate, jobId, dHash);
    const rURI = uri ?? dataURI({ jobId: Number(jobId), deliverableHash: dHash, gate });
    const r = await send(workerKey, need('validation'), 'ValidationRegistry', 'validationRequest',
      [validator ?? job.validator, workerAgentId ?? job.workerAgentId, rURI, rHash], 'ValidationRequest');
    return { ...r, jobId: BigInt(jobId), requestHash: rHash, deliverableHash: dHash };
  }

  // The validator answers 0..100. responseHash is the deliverable hash (verdictArgs): the gate counts a verdict
  // only when it names the deliverable it judged. report goes on-chain as a data URI.
  async function respond(validatorKey, { requestHash: rHash, response, report, deliverableHash: dHash } = {}) {
    const r = await send(validatorKey, need('validation'), 'ValidationRegistry', 'validationResponse',
      verdictArgs({ requestHash: rHash, response, report, deliverableHash: dHash }), 'ValidationResponse');
    return { ...r, requestHash: rHash, response };
  }

  // The DocDec verifier's whole turn: check it was handed the job's own question and sources (their hashes must be
  // the ones the job committed on-chain, else it refuses and signs nothing: a worker cannot have it judge
  // substitute sources), run its rule (sdk/verify.mjs) on the deliverable, rebuild the deliverable and request
  // hashes from what it judged, and sign PASS (100) or FAIL (0) for exactly that.
  async function validate(validatorKey, { jobId, question, sources, answer, claims } = {}) {
    const job = await getJob(jobId);
    const root = sourcesRoot(sources);
    if (root !== job.sourcesRoot) {
      throw Object.assign(new Error(`validate refused: these are not the sources job ${jobId} committed (sourcesRoot ${root}, the job's ${job.sourcesRoot}); nothing was signed`), { code: 'SourcesNotCommitted' });
    }
    const qHash = questionHash(question);
    if (qHash !== job.questionHash) {
      throw Object.assign(new Error(`validate refused: this is not the question job ${jobId} committed (questionHash ${qHash}, the job's ${job.questionHash}); nothing was signed`), { code: 'QuestionNotCommitted' });
    }
    const verdict = verifyDeliverable({ question, sources, deliverable: { answer, claims } });
    const dHash = deliverableHash(question, root, answer, claims);
    const rHash = requestHash(chain.chainId, need('gate'), jobId, dHash);
    const report = { jobId: Number(jobId), verdict: verdict.verdict, reason: verdict.reason, coverage: verdict.coverage ?? null, tag: TAG };
    const r = await respond(validatorKey, { requestHash: rHash, response: verdict.response, report, deliverableHash: dHash });
    return { ...r, verdict, deliverableHash: dHash };
  }

  // Anyone may release: the gate pays the worker's agentWallet only on the job validator's PASS for this
  // deliverable AND its own on-chain verbatim re-check. Only the documents a claim cites go on-chain in full
  // (releaseArgs); { all: true } sends every document.
  async function release(key, { jobId, sources, answer, claims, all = false } = {}) {
    return send(key, need('gate'), 'FulfilmentGate', 'release', releaseArgs(jobId, sources, answer, claims, { all }), 'Released');
  }

  // Anyone may refund once the job's validator answered FAIL for the submitted deliverable, or the deadline passed.
  async function refund(key, { jobId } = {}) {
    return send(key, need('gate'), 'FulfilmentGate', 'refund', [BigInt(jobId)], 'Refunded');
  }

  // ── reads ────────────────────────────────────────────────────────────────

  async function getJob(jobId) {
    const j = await read(need('gate'), 'FulfilmentGate', 'getJob', [BigInt(jobId)]);
    return { ...j, stateName: JOB_STATES[j.state] };
  }
  async function getListing(listingId) {
    const [workerAgentId, validator, price, expiry, active, termsURI] = await read(need('market'), 'Fallmarket', 'getListing', [BigInt(listingId)]);
    return { workerAgentId, validator, price, expiry, active, termsURI };
  }
  async function isLive(listingId) {
    return read(need('market'), 'Fallmarket', 'isLive', [BigInt(listingId)]);
  }
  async function getSession({ account, session } = {}) {
    const [cap, spent, expiry, nonce, active] = await read(accountOf(account), 'AgentAccount', 'sessions', [session]);
    return { cap, spent, expiry, nonce, active };
  }
  async function remaining({ account, session } = {}) {
    return read(accountOf(account), 'AgentAccount', 'remaining', [session]);
  }
  async function isAllowed({ account, session, recipient } = {}) {
    return read(accountOf(account), 'AgentAccount', 'isAllowed', [session, recipient]);
  }
  async function trustsValidator({ account, validator } = {}) {
    return read(accountOf(account), 'AgentAccount', 'trustsValidator', [validator]);
  }
  async function trustsWorker({ account, workerAgentId } = {}) {
    return read(accountOf(account), 'AgentAccount', 'trustsWorker', [BigInt(workerAgentId)]);
  }
  async function validationStatus(rHash) {
    const [validator, agentId, response, responseHash, tag, lastUpdate] = await read(need('validation'), 'ValidationRegistry', 'getValidationStatus', [rHash]);
    return { validator, agentId, response, responseHash, tag, lastUpdate };
  }
  async function agentWallet(agentId) {
    return getAddress(await read(need('identity'), 'AgentIdentityRegistry', 'getAgentWallet', [BigInt(agentId)]));
  }
  async function balanceOf(address) {
    return read(need('token'), 'MockUSD8', 'balanceOf', [address]);
  }

  const explorerTx = (hash) => (chain.explorer ? `${chain.explorer}/tx/${hash}` : null);

  return {
    chain, art, contracts: c, explorerTx,
    deploy, deployAccount, sendGas, fund,
    register, bindAgentWallet,
    grantSession, setTrustedValidator, setTrustedWorker, revokeSession,
    signSessionAction, relaySessionAction, sessionAction, previewSessionAction, openJob,
    listJob, prune,
    submit, requestValidation, respond, validate, release, refund,
    getJob, getListing, isLive, getSession, remaining, isAllowed, trustsValidator, trustsWorker, validationStatus, agentWallet, balanceOf,
  };
}
