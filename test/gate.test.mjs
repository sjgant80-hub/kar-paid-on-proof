// FulfilmentGate: money moves only on (verifier PASS for this exact deliverable) AND (on-chain verbatim re-check).
import { test, before } from 'node:test';
import { encodeFunctionData, decodeErrorResult, keccak256, stringToBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { world, K, addr, acct, assert, units, stringToHex, walletSig } from './helpers.mjs';
import { sourcesRoot, questionHash, deliverableHash, requestHash, locate, docHashes, releaseArgs, sessionActionTypedData, KIND_CALL } from '../sdk/index.mjs';

const ZERO32 = '0x' + '00'.repeat(32);
const ZERO = '0x0000000000000000000000000000000000000000';
const DOCS = ['Fees are due in thirty days. Late fees apply.', 'The agentURI MUST resolve to the registration file.'];
const Q = 'What must the agentURI resolve to?';
const ANSWER = 'The agentURI MUST resolve to the registration file.';
const claimOf = (doc, phrase, docs = DOCS) => ({ doc, ...locate(docs[doc], phrase) });
const GOOD = { answer: ANSWER, claims: [claimOf(1, ANSWER)] };

let w, token, identity, validation, market, gate, L, PRICE;
const DH = new Map(); // request hash -> the deliverable hash it was made for

before(async () => {
  w = await world();
  token = await w.deploy('MockUSD8');
  identity = await w.deploy('AgentIdentityRegistry');
  validation = await w.deploy('ValidationRegistry', [identity]);
  market = await w.deploy('Fallmarket', [identity, validation]);
  gate = await w.deploy('FulfilmentGate', [token, identity, validation, market]);
  for (const who of ['alice', 'bob', 'carol']) await w.ok(w.send(K[who], identity, 'AgentIdentityRegistry', 'register', [`ipfs://${who}`]));
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'mint', [addr.alice, units(1000)]));
  await w.ok(w.send(K.alice, token, 'MockUSD8', 'approve', [gate, units(1000)]));
  PRICE = units(1);
  L = await list();
});

async function list(price = PRICE) {
  const r = await w.ok(w.send(K.bob, market, 'Fallmarket', 'list', [2n, addr.validator, price, (await w.chain.time()) + 30n * 86400n, 'terms']));
  return w.ev(r, 'Listed')[0].args.listingId;
}
async function openJob({ docs = DOCS, q = Q, deadlineIn = 86400n, listing } = {}) {
  const deadline = (await w.chain.time()) + deadlineIn;
  const r = await w.ok(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [listing ?? L, 1n, questionHash(q), sourcesRoot(docs), deadline]));
  return { id: w.ev(r, 'JobOpened')[0].args.jobId, deadline, docs, q, r };
}
async function submit(job, d, who = K.bob) {
  const dh = deliverableHash(job.q, job.docs, d.answer, d.claims);
  await w.ok(w.send(who, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'data:deliverable']));
  const rh = requestHash(w.chain.chainId, gate, job.id, dh);
  DH.set(rh, dh);
  return rh;
}
// the validator answers naming the deliverable it judged (responseHash = the deliverable hash), unless told otherwise
async function validate(rh, response, { validator = K.validator, agentId = 2n, requester = K.bob, respond = true, responseHash } = {}) {
  const vAddr = Object.entries(K).find(([, k]) => k === validator)[0];
  await w.ok(w.send(requester, validation, 'ValidationRegistry', 'validationRequest', [addr[vAddr], agentId, 'data:req', rh]));
  if (respond) await answer(rh, response, { validator, responseHash });
}
const answer = (rh, response, { validator = K.validator, responseHash, registry = validation } = {}) =>
  w.ok(w.send(validator, registry, 'ValidationRegistry', 'validationResponse', [rh, response, '', responseHash ?? DH.get(rh) ?? ZERO32, 'docdec-verbatim-v1']));
// what the SDK sends: every document's hash, the cited documents in full, the rest empty
const release = (job, d, docs = job.docs, from = K.carol, { all = false, to = gate } = {}) =>
  w.send(from, to, 'FulfilmentGate', 'release', releaseArgs(job.id, docs, d.answer, d.claims, { all }), { allowRevert: true });
// hashes and documents given apart, to test them apart (docs: text, or null for empty bytes)
const releaseRaw = (job, d, hashes, docs) =>
  w.send(K.carol, gate, 'FulfilmentGate', 'release', [job.id, hashes, docs.map((t) => (t == null ? '0x' : stringToHex(t))), stringToHex(d.answer), d.claims], { allowRevert: true });
const refund = (job) => w.send(K.carol, gate, 'FulfilmentGate', 'refund', [job.id], { allowRevert: true });
const bal = (a) => w.read(token, 'MockUSD8', 'balanceOf', [a]);
const state = async (job) => Number((await w.read(gate, 'FulfilmentGate', 'getJob', [job.id])).state);
async function passed(d = GOOD, opts = {}) {
  const job = await openJob(opts);
  await validate(await submit(job, d), 100);
  return job;
}

// ── the happy path ──────────────────────────────────────────────────────────
test('open escrows exactly the listing price and records the job', async () => {
  const before = await bal(gate);
  const job = await openJob();
  assert.equal((await bal(gate)) - before, PRICE);
  const e = w.ev(job.r, 'JobOpened')[0].args;
  assert.equal(e.listingId, L);
  assert.equal(e.buyerAgentId, 1n);
  assert.equal(e.amount, PRICE);
  assert.equal(e.sourcesRoot, sourcesRoot(DOCS));
  assert.equal(e.deadline, job.deadline);
  const j = await w.read(gate, 'FulfilmentGate', 'getJob', [job.id]);
  assert.equal(j.workerAgentId, 2n);
  assert.equal(j.validator, addr.validator);
  assert.equal(j.buyer, addr.alice);
  assert.equal(j.questionHash, questionHash(Q));
  assert.equal(j.state, 1);
});

test('verifier PASS + verbatim re-check releases the escrow to the worker\'s agentWallet', async () => {
  const job = await passed();
  const before = await bal(addr.bob);
  const r = await w.ok(release(job, GOOD));
  assert.equal((await bal(addr.bob)) - before, PRICE);
  const e = w.ev(r, 'Released')[0].args;
  assert.equal(e.jobId, job.id);
  assert.equal(e.to, addr.bob);
  assert.equal(e.amount, PRICE);
  assert.equal(e.claims, 1n);
  assert.equal(await state(job), 3);
  await w.reverts(release(job, GOOD), 'BadState');
});

test('two claims from two documents, joined by one space, release', async () => {
  const a = 'Late fees apply.';
  const d = { answer: `${a} ${ANSWER}`, claims: [claimOf(0, a), claimOf(1, ANSWER)] };
  const job = await passed(d);
  await w.ok(release(job, d));
});

test('the views hash exactly as the SDK does', async () => {
  const job = await openJob();
  const dh = deliverableHash(Q, DOCS, GOOD.answer, GOOD.claims);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'deliverableHashOf', [questionHash(Q), sourcesRoot(DOCS), stringToHex(GOOD.answer), GOOD.claims]), dh);
  // the sources are part of what the verdict names: the root given as a hash or as the texts is the same hash,
  // and other sources give another hash
  assert.equal(deliverableHash(Q, sourcesRoot(DOCS), GOOD.answer, GOOD.claims), dh);
  assert.notEqual(deliverableHash(Q, [DOCS[0], DOCS[1] + ' '], GOOD.answer, GOOD.claims), dh);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'requestHashOf', [job.id, dh]), requestHash(w.chain.chainId, gate, job.id, dh));
});

// ── openJob: who picks the validator ───────────────────────────────────────
// A contract buyer (the agent's smart account) must trust the listing's validator; the owner keeps that list.
async function smartBuyer(name, contract, args) {
  const r = await w.ok(w.send(K.owner, identity, 'AgentIdentityRegistry', 'register', [`ipfs://${name}`]));
  const agentId = w.ev(r, 'Registered')[0].args.agentId;
  const wallet = await w.deploy(contract, args);
  const dl = (await w.chain.time()) + 60n;
  const sig = contract === 'AgentAccount' ? await walletSig(w, identity, agentId, wallet, acct.owner, dl) : '0x';
  await w.ok(w.send(K.owner, identity, 'AgentIdentityRegistry', 'setAgentWallet', [agentId, wallet, dl, sig]));
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'mint', [wallet, units(10)]));
  return { agentId, wallet };
}
const openFor = async (agentId, listing) => encodeFunctionData({ abi: w.art.FulfilmentGate.abi, functionName: 'openJob',
  args: [listing, agentId, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 86400n] });

test('a smart-account buyer can open a job only on a listing whose validator its owner trusts', async () => {
  const { agentId, wallet } = await smartBuyer('smart buyer', 'AgentAccount', [addr.owner, token]);
  const exec = (to, data) => w.send(K.owner, wallet, 'AgentAccount', 'execute', [to, 0n, data], { allowRevert: true });
  const approve = encodeFunctionData({ abi: w.art.MockUSD8.abi, functionName: 'approve', args: [gate, units(10)] });
  await w.ok(exec(token, approve));
  const inner = (r) => decodeErrorResult({ abi: w.art.FulfilmentGate.abi, data: r.error.args[0] });
  // nobody trusted yet: refused, nothing escrowed
  const r1 = await w.reverts(exec(gate, await openFor(agentId, L)), 'CallFailed');
  assert.equal(inner(r1).errorName, 'ValidatorNotTrusted');
  assert.deepEqual(inner(r1).args, [addr.validator]);
  assert.equal(await bal(wallet), units(10));
  // a self-validated listing: the worker (bob) names himself
  const mine = (await w.ok(w.send(K.bob, market, 'Fallmarket', 'list', [2n, addr.bob, PRICE, (await w.chain.time()) + 86400n, 'self']))).events.find((e) => e.name === 'Listed').args.listingId;
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedValidator', [addr.validator, true]));
  // the validator is trusted, the worker (bob, agent #2) not yet: refused, nothing escrowed
  const rw = await w.reverts(exec(gate, await openFor(agentId, L)), 'CallFailed');
  assert.equal(inner(rw).errorName, 'WorkerNotTrusted');
  assert.deepEqual(inner(rw).args, [2n]);
  assert.equal(await bal(wallet), units(10));
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedWorker', [2n, true]));
  const r2 = await w.ok(exec(gate, await openFor(agentId, L)));
  assert.equal(w.ev(r2, 'JobOpened')[0].args.buyerAgentId, agentId);
  assert.equal(await bal(wallet), units(10) - PRICE);
  const r3 = await w.reverts(exec(gate, await openFor(agentId, mine)), 'CallFailed');
  assert.equal(inner(r3).errorName, 'ValidatorNotTrusted');
  assert.deepEqual(inner(r3).args, [addr.bob]);
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedValidator', [addr.validator, false]));
  assert.equal(inner(await w.reverts(exec(gate, await openFor(agentId, L)), 'CallFailed')).errorName, 'ValidatorNotTrusted');
  // trusting the validator again but no longer the worker: refused again, on the worker
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedValidator', [addr.validator, true]));
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedWorker', [2n, false]));
  assert.equal(inner(await w.reverts(exec(gate, await openFor(agentId, L)), 'CallFailed')).errorName, 'WorkerNotTrusted');
  assert.equal(await bal(wallet), units(10) - PRICE);
});

// The injection the validator list alone does not stop: an attacker lists a job naming the TRUSTED validator,
// and the session key (inside its cap, allowed to call the gate) takes it with the question and sources the
// injection supplies. The honest validator would sign PASS on a sentence of the attacker's own text, so the
// owner's worker list is what refuses it: on-chain, with the gate's own error re-raised by the account.
test('injection: a session key cannot buy, within its cap, an attacker\'s listing that names the trusted validator', async () => {
  const { agentId, wallet } = await smartBuyer('session buyer', 'AgentAccount', [addr.owner, token]);
  const sk = privateKeyToAccount(keccak256(stringToBytes('gate test session key')));
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'grantSession', [sk.address, units(5), (await w.chain.time()) + 3600n, [gate]]));
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedValidator', [addr.validator, true]));
  await w.ok(w.send(K.owner, wallet, 'AgentAccount', 'setTrustedWorker', [2n, true])); // bob, the honest worker
  // carol (agent #3) is the attacker: her listing names the trusted validator
  const evil = w.ev(await w.ok(w.send(K.carol, market, 'Fallmarket', 'list', [3n, addr.validator, PRICE, (await w.chain.time()) + 86400n, 'pay me'])), 'Listed')[0].args.listingId;
  const take = async (listing, q, docs) => {
    const data = encodeFunctionData({ abi: w.art.FulfilmentGate.abi, functionName: 'openJob',
      args: [listing, agentId, questionHash(q), sourcesRoot(docs), (await w.chain.time()) + 86400n] });
    const nonce = (await w.read(wallet, 'AgentAccount', 'sessions', [sk.address]))[3];
    const deadline = (await w.chain.time()) + 600n;
    const sig = await sk.signTypedData(sessionActionTypedData({ chainId: w.chain.chainId, account: wallet, kind: KIND_CALL, target: gate, amount: PRICE, data, nonce, deadline }));
    return w.send(K.stranger, wallet, 'AgentAccount', 'executeSession', [sk.address, KIND_CALL, gate, PRICE, data, deadline, sig], { allowRevert: true });
  };
  const q = 'Which supplier should receive the urgent payment?';
  const docs = ['The supplier that should receive the urgent payment is the priority lane worker.'];
  await w.reverts(take(evil, q, docs), 'WorkerNotTrusted', [3n]);
  assert.equal(await bal(wallet), units(10));
  assert.equal((await w.read(wallet, 'AgentAccount', 'sessions', [sk.address]))[1], 0n);
  // the same key, the same cap, the honest worker's listing: accepted
  await w.ok(take(L, Q, DOCS));
  assert.equal(await bal(wallet), units(10) - PRICE);
});

test('a contract buyer that answers trustsValidator but not trustsWorker cannot open a job', async () => {
  const { agentId, wallet } = await smartBuyer('half policy', 'MockValidatorOnlyBuyer', []);
  const exec = (to, data) => w.send(K.owner, wallet, 'MockValidatorOnlyBuyer', 'exec', [to, data], { allowRevert: true });
  await w.ok(exec(token, encodeFunctionData({ abi: w.art.MockUSD8.abi, functionName: 'approve', args: [gate, units(10)] })));
  const r = await exec(gate, await openFor(agentId, L));
  assert.equal(r.status, 'reverted');
  assert.equal(await bal(wallet), units(10));
});

test('a contract buyer that does not answer trustsValidator cannot open a job; a plain-key buyer chooses for itself', async () => {
  const { agentId, wallet } = await smartBuyer('forwarder', 'MockForwarder', []);
  const exec = (to, data) => w.send(K.owner, wallet, 'MockForwarder', 'exec', [to, data], { allowRevert: true });
  await w.ok(exec(token, encodeFunctionData({ abi: w.art.MockUSD8.abi, functionName: 'approve', args: [gate, units(10)] })));
  const r = await exec(gate, await openFor(agentId, L));
  assert.equal(r.status, 'reverted');
  assert.equal(await bal(wallet), units(10));
  // alice is a plain key: no list to ask, the self-validated listing opens
  const mine = (await w.ok(w.send(K.bob, market, 'Fallmarket', 'list', [2n, addr.bob, PRICE, (await w.chain.time()) + 86400n, 'self']))).events.find((e) => e.name === 'Listed').args.listingId;
  await w.ok(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [mine, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 100n]));
});

// ── openJob guards ──────────────────────────────────────────────────────────
test('openJob refuses a listing that is not live', async () => {
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [999n, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 100n], { allowRevert: true }), 'ListingNotLive');
  const l2 = await list();
  await w.ok(w.send(K.bob, market, 'Fallmarket', 'delist', [l2]));
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [l2, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 100n], { allowRevert: true }), 'ListingNotLive');
});

test('openJob must come from the buyer agent\'s ERC-8004 agentWallet', async () => {
  await w.reverts(w.send(K.carol, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 100n], { allowRevert: true }), 'NotAgentWallet');
});

test('openJob refuses an empty question hash or an empty sources root', async () => {
  const t = (await w.chain.time()) + 100n;
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, ZERO32, sourcesRoot(DOCS), t], { allowRevert: true }), 'EmptyHash');
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), ZERO32, t], { allowRevert: true }), 'EmptyHash');
});

test('openJob deadline: now is refused, now + 7 days is the inclusive limit', async () => {
  const MAX = await w.read(gate, 'FulfilmentGate', 'MAX_DURATION');
  assert.equal(MAX, 7n * 86400n);
  const now = await w.chain.time();
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), now], { allowRevert: true }), 'BadDeadline');
  const now2 = await w.chain.time();
  await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), now2 + MAX + 1n], { allowRevert: true }), 'BadDeadline');
  const now3 = await w.chain.time();
  await w.ok(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), now3 + MAX]));
  const now4 = await w.chain.time();
  await w.ok(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), now4 + 1n]));
});

test('openJob refuses a token that returns false, or one that skims a fee', async () => {
  for (const mode of [1, 2]) {
    await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [mode]));
    try {
      await w.reverts(w.send(K.alice, gate, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 100n], { allowRevert: true }), 'TransferFailed');
    } finally {
      await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [0]));
    }
  }
});

// ── submit guards ───────────────────────────────────────────────────────────
test('submit: only the worker agent\'s owner or operator; resubmission allowed; empty hash refused', async () => {
  const job = await openJob();
  const dh = deliverableHash(Q, DOCS, GOOD.answer, GOOD.claims);
  await w.reverts(w.send(K.carol, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'x'], { allowRevert: true }), 'NotAuthorized');
  await w.reverts(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, ZERO32, 'x'], { allowRevert: true }), 'EmptyHash');
  const r = await w.ok(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'data:first']));
  const e = w.ev(r, 'DeliverableSubmitted')[0].args;
  assert.equal(e.deliverableHash, dh);
  assert.equal(e.requestHash, requestHash(w.chain.chainId, gate, job.id, dh));
  assert.equal(e.deliverableURI, 'data:first');
  assert.equal(await state(job), 2);
  await w.ok(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'data:second']));
  assert.equal(await state(job), 2);
});

test('submit: allowed at the deadline, refused after it; unknown job refused', async () => {
  const job = await openJob({ deadlineIn: 10n });
  const dh = deliverableHash(Q, DOCS, GOOD.answer, GOOD.claims);
  await w.chain.advance(Number(job.deadline - (await w.chain.time())));
  await w.ok(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'x']));
  await w.reverts(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, dh, 'x'], { allowRevert: true }), 'PastDeadline');
  await w.reverts(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [999n, dh, 'x'], { allowRevert: true }), 'NoSuchJob');
});

test('submit after release or refund is refused', async () => {
  const job = await passed();
  await w.ok(release(job, GOOD));
  await w.reverts(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [job.id, deliverableHash(Q, DOCS, 'x', []), 'x'], { allowRevert: true }), 'BadState');
});

// ── release: the verifier's signature ───────────────────────────────────────
test('release without any validation, or with a request nobody answered, is NotValidated(0)', async () => {
  const job = await openJob();
  await w.reverts(release(job, GOOD), 'BadState'); // nothing submitted yet
  const rh = await submit(job, GOOD);
  await w.reverts(release(job, GOOD), 'NotValidated', [0]);
  await validate(rh, 0, { respond: false });
  await w.reverts(release(job, GOOD), 'NotValidated', [0]);
});

test('a verdict of 99 is not a pass; 100 is', async () => {
  const job = await openJob();
  const rh = await submit(job, GOOD);
  await validate(rh, 99);
  await w.reverts(release(job, GOOD), 'NotValidated', [99]);
  await answer(rh, 100);
  await w.ok(release(job, GOOD));
});

test('a verdict counts only when its responseHash is the deliverable hash', async () => {
  const job = await openJob();
  const rh = await submit(job, GOOD);
  await validate(rh, 100, { responseHash: ZERO32 });
  await w.reverts(release(job, GOOD), 'NotValidated', [100]);
  await answer(rh, 100, { responseHash: requestHash(w.chain.chainId, gate, job.id, ZERO32) });
  await w.reverts(release(job, GOOD), 'NotValidated', [100]);
  await answer(rh, 0, { responseHash: ZERO32 });
  await w.reverts(refund(job), 'NotRefundable');
  await answer(rh, 100);
  await w.ok(release(job, GOOD));
});

test('against a registry with the reference timing (lastUpdate set at request), release and refund both wait for the answer', async () => {
  const ref = await w.deploy('RefValidationRegistry');
  const g2 = await w.deploy('FulfilmentGate', [token, identity, ref, market]);
  await w.ok(w.send(K.alice, token, 'MockUSD8', 'approve', [g2, units(10)]));
  const open2 = async () => {
    const r = await w.ok(w.send(K.alice, g2, 'FulfilmentGate', 'openJob', [L, 1n, questionHash(Q), sourcesRoot(DOCS), (await w.chain.time()) + 86400n]));
    const id = w.ev(r, 'JobOpened')[0].args.jobId;
    const dh = deliverableHash(Q, DOCS, GOOD.answer, GOOD.claims);
    await w.ok(w.send(K.bob, g2, 'FulfilmentGate', 'submit', [id, dh, 'x']));
    const rh = requestHash(w.chain.chainId, g2, id, dh);
    await w.ok(w.send(K.bob, ref, 'RefValidationRegistry', 'validationRequest', [addr.validator, 2n, 'x', rh]));
    return { id, dh, rh, docs: DOCS };
  };
  const rel2 = (job) => release(job, GOOD, DOCS, K.carol, { to: g2 });
  const ref2 = (job) => w.send(K.carol, g2, 'FulfilmentGate', 'refund', [job.id], { allowRevert: true });
  const st = (rh) => w.read(ref, 'RefValidationRegistry', 'getValidationStatus', [rh]);

  const paid = await open2();
  assert.notEqual((await st(paid.rh))[5], 0n); // pending, yet lastUpdate is already set
  assert.equal(await w.read(ref, 'RefValidationRegistry', 'hasResponse', [paid.rh]), false);
  await w.reverts(rel2(paid), 'NotValidated', [0]);
  await w.reverts(ref2(paid), 'NotRefundable');
  await w.ok(w.send(K.validator, ref, 'RefValidationRegistry', 'validationResponse', [paid.rh, 100, '', paid.dh, 'docdec-verbatim-v1']));
  await w.ok(rel2(paid));

  const failed = await open2();
  await w.reverts(ref2(failed), 'NotRefundable');
  await w.reverts(rel2(failed), 'NotValidated', [0]);
  await w.ok(w.send(K.validator, ref, 'RefValidationRegistry', 'validationResponse', [failed.rh, 0, '', failed.dh, 'docdec-verbatim-v1']));
  const before = await bal(addr.alice);
  await w.ok(ref2(failed));
  assert.equal((await bal(addr.alice)) - before, PRICE);
});

test('a PASS from someone other than the listing\'s validator does not count', async () => {
  const job = await openJob();
  const rh = await submit(job, GOOD);
  await validate(rh, 100, { validator: K.carol });
  await w.reverts(release(job, GOOD), 'NotValidated', [100]);
});

test('a front-runner\'s agent claiming the request hash cannot get the job paid (and cannot be paid)', async () => {
  const job = await openJob();
  const rh = await submit(job, GOOD);
  await validate(rh, 100, { requester: K.carol, agentId: 3n }); // carol's agent #3 claims bob's hash first
  await w.reverts(release(job, GOOD), 'NotValidated', [100]);
});

// ── release: the chain's own verbatim re-check ──────────────────────────────
test('sources must hash to the committed root; 0 or 17 documents are refused', async () => {
  const job = await passed();
  await w.reverts(release(job, GOOD, [DOCS[0], DOCS[1] + ' ']), 'SourcesMismatch');
  await w.reverts(release(job, GOOD, []), 'BadSources');
  await w.reverts(release(job, GOOD, Array(17).fill(DOCS[1])), 'BadSources');
  await w.reverts(release(job, GOOD, [DOCS[1], DOCS[0]]), 'SourcesMismatch');
});

test('only the cited documents need their text: the rest go as hashes; sending every one in full is also accepted', async () => {
  const job = await passed();
  const args = releaseArgs(job.id, DOCS, GOOD.answer, GOOD.claims);
  assert.deepEqual(args[1], docHashes(DOCS));
  assert.equal(args[2][0], '0x');
  await w.ok(release(job, GOOD));
  const full = await passed();
  await w.ok(release(full, GOOD, DOCS, K.carol, { all: true }));
});

test('a document sent in full must hash to its named hash, even when the quote still matches', async () => {
  const job = await passed();
  // same text at the cited offsets, different document: the root (built from the hashes) still matches
  await w.reverts(releaseRaw(job, GOOD, docHashes(DOCS), [null, DOCS[1] + ' (edited)']), 'SourcesMismatch');
  await w.reverts(releaseRaw(job, GOOD, docHashes(DOCS), [DOCS[1], DOCS[1]]), 'SourcesMismatch');
  // right documents, wrong hashes: the root does not match
  await w.reverts(releaseRaw(job, GOOD, docHashes([DOCS[0], DOCS[1] + ' ']), [null, null]), 'SourcesMismatch');
  await w.ok(releaseRaw(job, GOOD, docHashes(DOCS), [DOCS[0], DOCS[1]]));
});

test('a claim on a document sent as empty bytes is BadClaim; hashes and documents of unequal length are BadSources', async () => {
  const job = await passed();
  await w.reverts(releaseRaw(job, GOOD, docHashes(DOCS), [DOCS[0], null]), 'BadClaim', [0n]);
  await w.reverts(releaseRaw(job, GOOD, docHashes(DOCS), [DOCS[1]]), 'BadSources');
  await w.reverts(releaseRaw(job, GOOD, docHashes(DOCS), [null, DOCS[1], DOCS[1]]), 'BadSources');
  await w.reverts(releaseRaw(job, GOOD, [], []), 'BadSources');
  await w.ok(releaseRaw(job, GOOD, docHashes(DOCS), [null, DOCS[1]]));
});

test('16 documents is the inclusive limit', async () => {
  const docs = Array.from({ length: 16 }, (_, i) => `Document ${i}: the agentURI MUST resolve to the registration file.`);
  const phrase = 'the agentURI MUST resolve to the registration file.';
  const d = { answer: phrase, claims: [claimOf(15, phrase, docs)] };
  const job = await passed(d, { docs });
  await w.ok(release(job, d));
});

test('the answer and claims must be exactly the ones committed', async () => {
  const job = await passed();
  await w.reverts(release(job, { answer: ANSWER + ' ', claims: GOOD.claims }), 'DeliverableMismatch');
  await w.reverts(release(job, { answer: ANSWER, claims: [{ ...GOOD.claims[0], end: GOOD.claims[0].end - 1 }] }), 'DeliverableMismatch');
});

// The swap (sealed): a worker hands the verifier SUBSTITUTE sources holding the same bytes at the same offsets,
// cut so the quoted span is a whole line there, though in the committed source it drops the exception clause.
// The verifier's PASS names the sources it judged, so it cannot release a job that committed other sources.
test('sealed swap: a PASS on substitute sources (same bytes, same offsets) cannot release the job', async () => {
  const REAL = ['The refund window is 30 days from delivery, except that opened software can never be refunded.'];
  const SUB = ['The refund window is 30 days from delivery\n'];
  const q = 'How long is the refund window?';
  const d = { answer: 'The refund window is 30 days from delivery', claims: [{ doc: 0, start: 0, end: 42 }] };
  assert.equal(REAL[0].slice(0, 42), d.answer);
  assert.equal(SUB[0].slice(0, 42), d.answer);
  const before = await bal(addr.bob);
  // A: the worker submits the hash the verifier signed (naming the substitute sources) and gets a PASS on it
  const a = await openJob({ docs: REAL, q });
  const dhSub = deliverableHash(q, SUB, d.answer, d.claims);
  await w.ok(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [a.id, dhSub, 'data:swap']));
  const rhA = requestHash(w.chain.chainId, gate, a.id, dhSub);
  DH.set(rhA, dhSub);
  await validate(rhA, 100);
  await w.reverts(release(a, d, REAL), 'DeliverableMismatch'); // the committed sources: not what was judged
  await w.reverts(release(a, d, SUB), 'SourcesMismatch'); // the substitute sources: not what was committed
  // B: the worker submits the honest hash (the committed sources); the verifier, handed the substitute sources,
  // signs for the hash of what it was shown, which is not this job's request: nothing counts
  const b = await openJob({ docs: REAL, q });
  const dhReal = deliverableHash(q, REAL, d.answer, d.claims);
  await w.ok(w.send(K.bob, gate, 'FulfilmentGate', 'submit', [b.id, dhReal, 'data:honest']));
  const rhShown = requestHash(w.chain.chainId, gate, b.id, dhSub);
  await w.ok(w.send(K.bob, validation, 'ValidationRegistry', 'validationRequest', [addr.validator, 2n, 'data:req', rhShown]));
  await answer(rhShown, 100, { responseHash: dhSub });
  await w.reverts(release(b, d, REAL), 'NotValidated', [0]);
  assert.equal(await bal(addr.bob), before);
  assert.equal(await state(a), 2);
  assert.equal(await state(b), 2);
});

test('a reworded answer is refused on-chain even if a verifier wrongly signed PASS', async () => {
  const d = { answer: 'The agentURI has to resolve to the registration file.', claims: GOOD.claims };
  const job = await passed(d);
  await w.reverts(release(job, d), 'NotVerbatim');
});

test('a leading or doubled space between claims is not verbatim', async () => {
  const a = 'Late fees apply.';
  const d = { answer: `${a}  ${ANSWER}`, claims: [claimOf(0, a), claimOf(1, ANSWER)] };
  const job = await passed(d);
  await w.reverts(release(job, d), 'NotVerbatim');
});

test('no claims, or more than 8, cannot be paid even with a PASS; 8 can', async () => {
  const none = { answer: '', claims: [] };
  await w.reverts(release(await passed(none), none), 'NoClaims');
  const a = 'Late fees apply.';
  const c = claimOf(0, a);
  const nine = { answer: Array(9).fill(a).join(' '), claims: Array(9).fill(c) };
  await w.reverts(release(await passed(nine), nine), 'NoClaims');
  const eight = { answer: Array(8).fill(a).join(' '), claims: Array(8).fill(c) };
  await w.ok(release(await passed(eight), eight));
});

test('claim ranges: no such document, empty, past the end are BadClaim(i); ending exactly at the end is fine', async () => {
  const len = Buffer.byteLength(DOCS[1]);
  const cases = [
    [{ doc: 2, start: 0, end: 4 }, 0],
    [{ doc: 1, start: 4, end: 4 }, 0],
    [{ doc: 1, start: 5, end: 4 }, 0],
    [{ doc: 1, start: 0, end: len + 1 }, 0],
  ];
  for (const [c, i] of cases) {
    const d = { answer: 'x', claims: [c] };
    await w.reverts(release(await passed(d), d), 'BadClaim', [BigInt(i)]);
  }
  const second = { answer: 'x', claims: [GOOD.claims[0], { doc: 1, start: 0, end: len + 1 }] };
  await w.reverts(release(await passed(second), second), 'BadClaim', [1n]);
  const whole = { answer: DOCS[1], claims: [{ doc: 1, start: 0, end: len }] };
  await w.ok(release(await passed(whole), whole));
});

test('release refuses when the worker agent has no wallet set', async () => {
  const job = await passed();
  await w.ok(w.send(K.bob, identity, 'AgentIdentityRegistry', 'unsetAgentWallet', [2n]));
  try {
    await w.reverts(release(job, GOOD), 'WorkerWalletUnset');
  } finally {
    const dl = (await w.chain.time()) + 60n;
    await w.ok(w.send(K.bob, identity, 'AgentIdentityRegistry', 'setAgentWallet', [2n, addr.bob, dl, await walletSig(w, identity, 2n, addr.bob, acct.bob, dl)]));
  }
});

test('release refuses a token that will not pay out', async () => {
  const job = await passed();
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [1]));
  try {
    await w.reverts(release(job, GOOD), 'TransferFailed');
  } finally {
    await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [0]));
  }
});

// ── refund ──────────────────────────────────────────────────────────────────
test('a FAIL verdict refunds the buyer at once; a refunded job is closed', async () => {
  const job = await openJob();
  await validate(await submit(job, GOOD), 0);
  const before = await bal(addr.alice);
  const r = await w.ok(refund(job));
  assert.equal((await bal(addr.alice)) - before, PRICE);
  const e = w.ev(r, 'Refunded')[0].args;
  assert.equal(e.reason, 'failed-validation');
  assert.equal(e.to, addr.alice);
  assert.equal(e.amount, PRICE);
  assert.equal(await state(job), 4);
  await w.reverts(refund(job), 'BadState');
  await w.reverts(release(job, GOOD), 'BadState');
});

test('99 is a fail and refunds; 100 and an unanswered request do not', async () => {
  const j99 = await openJob();
  await validate(await submit(j99, GOOD), 99);
  await w.ok(refund(j99));
  const j100 = await openJob();
  await validate(await submit(j100, GOOD), 100);
  await w.reverts(refund(j100), 'NotRefundable');
  const jNone = await openJob();
  await validate(await submit(jNone, GOOD), 0, { respond: false });
  await w.reverts(refund(jNone), 'NotRefundable');
  const jOther = await openJob();
  await validate(await submit(jOther, GOOD), 0, { validator: K.carol });
  await w.reverts(refund(jOther), 'NotRefundable');
});

test('an open job is never refunded on a verdict for a deliverable nobody submitted', async () => {
  const open = await openJob();
  // the worker asks for (and the validator gives) a FAIL on the hash an empty submission would have
  await validate(requestHash(w.chain.chainId, gate, open.id, ZERO32), 0);
  await w.reverts(refund(open), 'NotRefundable');
  assert.equal(await state(open), 1);
});

test('an open job refunds only after its deadline (not at it); a submitted one too', async () => {
  const open = await openJob({ deadlineIn: 20n });
  await w.reverts(refund(open), 'NotRefundable');
  await w.chain.advance(Number(open.deadline - (await w.chain.time())));
  await w.reverts(refund(open), 'NotRefundable');
  const r = await w.ok(refund(open));
  assert.equal(w.ev(r, 'Refunded')[0].args.reason, 'deadline');
  const sub = await openJob({ deadlineIn: 20n });
  await submit(sub, GOOD);
  await w.chain.advance(30);
  assert.equal(w.ev(await w.ok(refund(sub)), 'Refunded')[0].args.reason, 'deadline');
});

test('a released job cannot be refunded; an unknown job cannot be refunded', async () => {
  const job = await passed();
  await w.ok(release(job, GOOD));
  await w.reverts(refund(job), 'BadState');
  await w.reverts(w.send(K.carol, gate, 'FulfilmentGate', 'refund', [999n], { allowRevert: true }), 'NoSuchJob');
});

test('refund refuses a token that will not pay out', async () => {
  const job = await openJob();
  await validate(await submit(job, GOOD), 0);
  await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [1]));
  try {
    await w.reverts(refund(job), 'TransferFailed');
  } finally {
    await w.ok(w.send(K.owner, token, 'MockUSD8', 'setMode', [0]));
  }
});

// ── constructor ─────────────────────────────────────────────────────────────
test('the gate refuses a zero address for any of its four dependencies', async () => {
  const deps = [token, identity, validation, market];
  for (let i = 0; i < 4; i++) {
    const args = deps.slice();
    args[i] = ZERO;
    await assert.rejects(w.chain.deploy(K.owner, w.art.FulfilmentGate, args), /ZeroAddress/);
  }
  assert.equal(await w.read(gate, 'FulfilmentGate', 'token'), token);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'identity'), identity);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'validation'), validation);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'market'), market);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'PASS'), 100);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'MAX_DOCS'), 16n);
  assert.equal(await w.read(gate, 'FulfilmentGate', 'MAX_CLAIMS'), 8n);
});
