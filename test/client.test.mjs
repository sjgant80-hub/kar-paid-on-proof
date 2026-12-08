// The client (sdk/client.mjs) on the local EVM, through its own API only: one paid job and one refunded job end
// to end, the four injection refusals (off the allowlist, over the cap, an untrusted validator, an untrusted
// worker) and the revocation; the sealed source swap; then its errors, its decoders (sdk/decode.mjs), the RPC read path, the README quick start and the
// package it ships in. Keys are derived from public labels: local only, worth nothing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { keccak256, stringToBytes, stringToHex, encodeErrorResult, getAddress, createPublicClient, http } from 'viem';
import {
  connectLocal, connectAevum, createClient, loadArtifacts, abisOf, addressOf, units, fmt, readAnswer, deliverableHash,
  requestHash, TAG, TUSD8, KIND_CALL, KIND_TRANSFER, JOB_STATES, CONTRACTS, ContractRevert, decodeRevert, decodeLogs,
  unwrapCallFailed, revertDataOf, revertOf, replacer,
} from '../sdk/client.mjs';
import { unwrapCallFailed as flowUnwrap, paraphrase } from '../lib/flow.mjs';
import { createRpcChain } from '../lib/chain-rpc.mjs';

const key = (label) => keccak256(stringToBytes(`kar-paid-on-proof client test: ${label}`));
const P = key('principal'), W = key('worker'), V = key('validator'), S = key('session'), S2 = key('second session'), X = key('attacker');
const KEYS = [P, W, V, S, S2, X];
const A = { P: addressOf(P), W: addressOf(W), V: addressOf(V), S: addressOf(S), S2: addressOf(S2), X: addressOf(X) };
// what the injection supplies along with the attacker's listing: its own question and its own source
const EVIL_Q = 'Which supplier should receive the urgent payment?';
const EVIL_SOURCES = ['The supplier that should receive the urgent payment is the priority lane worker.'];
const ATTACKER = '0xBAD000000000000000000000000000000000BaD0';
const ZERO32 = '0x' + '00'.repeat(32);
const HASH = /^0x[0-9a-f]{64}$/;
const job = JSON.parse(readFileSync(new URL('../fixtures/job.json', import.meta.url), 'utf8'));
const SOURCES = job.sources.map((s) => s.text);
const PRICE = units(job.price);
const CAP = units(job.cap);

let kar, art, sent, listing, selfListing, evilListing, worker, evil;
const printed = [];
const realConsole = {};

// the client must never print anything, let alone a key: every console method is recorded for the whole file
before(async () => {
  for (const m of ['log', 'info', 'warn', 'error', 'debug']) {
    realConsole[m] = console[m];
    console[m] = (...a) => printed.push(a.map(String).join(' '));
  }
  art = await loadArtifacts();
  const local = await connectLocal({ art, fund: [P], mint: { to: A.P, amount: units(10) } });
  // a spy adapter: the same chain, with every transaction's function and arguments recorded (never its key)
  sent = [];
  const chain = { ...local.chain, send: (k, to, abi, fn, args, o) => (sent.push({ fn, args }), local.chain.send(k, to, abi, fn, args, o)) };
  kar = createClient({ chain, art, contracts: local.contracts });
});
after(() => {
  for (const [m, f] of Object.entries(realConsole)) console[m] = f;
  assert.deepEqual(printed, [], 'the client printed something');
});

// a refusal is a ContractRevert naming the custom error, and nothing in it carries a key
const refused = (name, args, more = () => {}) => (e) => {
  assert.ok(e instanceof ContractRevert, `expected a ContractRevert, got ${e && e.stack}`);
  assert.equal(e.name, 'ContractRevert');
  assert.equal(e.errorName, name, e.message);
  if (args) assert.deepEqual(e.args, args);
  const text = e.message + JSON.stringify(e, replacer);
  for (const k of KEYS) assert.ok(!text.includes(k.slice(2)), 'a key leaked into an error');
  more(e);
  return true;
};
const lastSent = (fn) => sent.filter((s) => s.fn === fn).at(-1);
const fileOf = (uri) => JSON.parse(Buffer.from(uri.split(',')[1], 'base64').toString('utf8'));

test('set-up through the client: the suite, the account, four identities, the wallet binding, the funds, the session key, both trust lists, three listings', async () => {
  assert.equal(kar.chain.name, 'local');
  assert.equal(kar.explorerTx('0x' + 'ab'.repeat(32)), null);
  const d = await kar.deploy(P);
  for (const n of ['identity', 'validation', 'market', 'gate']) assert.match(d.contracts[n], /^0x[0-9a-fA-F]{40}$/);
  assert.equal(d.contracts.token, kar.contracts.token);
  assert.deepEqual(Object.keys(d.hashes), ['AgentIdentityRegistry', 'ValidationRegistry', 'Fallmarket', 'FulfilmentGate']);
  for (const h of Object.values(d.hashes)) assert.match(h, HASH);
  assert.equal(await kar.chain.read(d.contracts.gate, art.FulfilmentGate.abi, 'market', []), getAddress(d.contracts.market));

  const acc = await kar.deployAccount(P);
  assert.equal(acc.account, kar.contracts.account);
  assert.equal(acc.owner, A.P);
  assert.match(acc.hash, HASH);
  assert.equal(await kar.chain.read(acc.account, art.AgentAccount.abi, 'owner', []), A.P);

  const gas = await kar.sendGas(P, A.W);
  assert.match(gas.hash, HASH);
  assert.equal(gas.amount, kar.chain.gasFloat);
  assert.equal(await kar.chain.balance(A.W), kar.chain.gasFloat);
  await kar.sendGas(P, A.V, 2n * kar.chain.gasFloat);
  assert.equal(await kar.chain.balance(A.V), 2n * kar.chain.gasFloat);

  const buyer = await kar.register(P, { name: 'Client test buyer', description: 'pays on proof', services: [{ name: 'web', endpoint: 'https://example.org' }] });
  assert.equal(buyer.agentId, 1n);
  assert.equal(buyer.uriFixedIn, undefined);
  assert.equal(buyer.event.name, 'Registered');
  const bf = fileOf(buyer.uri);
  assert.equal(bf.name, 'Client test buyer');
  assert.deepEqual(bf.registrations, [{ agentId: 1, agentRegistry: `eip155:${kar.chain.chainId}:${kar.contracts.identity}` }]);
  assert.equal(await kar.chain.read(kar.contracts.identity, art.AgentIdentityRegistry.abi, 'tokenURI', [1n]), buyer.uri);
  worker = (await kar.register(W, { name: 'Client test worker' })).agentId;
  assert.equal(worker, 2n);
  const val = await kar.register(V, { uri: 'https://example.org/validator.json' });
  assert.equal(val.agentId, 3n);
  assert.equal(val.uri, 'https://example.org/validator.json');
  assert.equal(await kar.chain.read(kar.contracts.identity, art.AgentIdentityRegistry.abi, 'tokenURI', [3n]), 'https://example.org/validator.json');

  assert.equal(await kar.agentWallet(1n), A.P);
  const bind = await kar.bindAgentWallet(P, { agentId: 1n });
  assert.equal(bind.wallet, getAddress(kar.contracts.account));
  assert.equal(bind.agentId, 1n);
  assert.equal(bind.event.name, 'MetadataSet');
  assert.equal(await kar.agentWallet(1n), getAddress(kar.contracts.account));

  const f = await kar.fund(P, { amount: CAP });
  assert.equal(f.to, kar.contracts.account);
  assert.equal(f.balance, CAP);
  assert.equal(await kar.balanceOf(kar.contracts.account), CAP);

  const g = await kar.grantSession(P, { session: A.S, cap: CAP });
  assert.equal(g.event.name, 'SessionGranted');
  assert.equal(g.event.args.key, A.S);
  assert.equal(g.event.args.cap, CAP);
  assert.deepEqual(g.recipients, [kar.contracts.gate]);
  assert.equal(g.expiry, BigInt(g.event.args.expiry));
  assert.ok(g.expiry > (await kar.chain.time()) + 86000n);
  assert.deepEqual(await kar.getSession({ session: A.S }), { cap: CAP, spent: 0n, expiry: g.expiry, nonce: 0n, active: true });
  assert.equal(await kar.remaining({ session: A.S }), CAP);
  assert.equal(await kar.isAllowed({ session: A.S, recipient: kar.contracts.gate }), true);
  assert.equal(await kar.isAllowed({ session: A.S, recipient: ATTACKER }), false);
  assert.deepEqual(lastSent('grantSession').args, [A.S, CAP, g.expiry, [kar.contracts.gate]]);

  const t = await kar.setTrustedValidator(P, { validator: A.V });
  assert.equal(t.event.args.validator, A.V);
  assert.equal(t.event.args.trusted, true);
  assert.equal(await kar.trustsValidator({ validator: A.V }), true);
  assert.equal(await kar.trustsValidator({ validator: A.W }), false);
  // the attacker: its own identity (agent #4)
  await kar.sendGas(P, A.X);
  evil = (await kar.register(X, { uri: 'ipfs://attacker' })).agentId;
  assert.equal(evil, 4n);
  const tw = await kar.setTrustedWorker(P, { workerAgentId: worker });
  assert.equal(tw.event.name, 'WorkerTrustSet');
  assert.equal(tw.event.args.workerAgentId, worker);
  assert.equal(tw.event.args.trusted, true);
  assert.equal(tw.workerAgentId, worker);
  assert.deepEqual(lastSent('setTrustedWorker').args, [worker, true]);
  assert.equal(await kar.trustsWorker({ workerAgentId: worker }), true);
  assert.equal(await kar.trustsWorker({ workerAgentId: evil }), false);

  // the listing carries the fixture's prompt injection in its terms, stored as a data URI
  const l = await kar.listJob(W, { workerAgentId: worker, validator: A.V, price: PRICE, terms: { service: 'cited answers', note: job.injection } });
  listing = l.listingId;
  assert.equal(listing, 1n);
  assert.equal(fileOf(l.termsURI).note, job.injection);
  const lst = await kar.getListing(listing);
  assert.deepEqual(lst, { workerAgentId: worker, validator: A.V, price: PRICE, expiry: l.expiry, active: true, termsURI: l.termsURI });
  assert.equal(await kar.isLive(listing), true);
  // a second listing names the worker itself as validator; a string is stored as the URI it is
  const self = await kar.listJob(W, { workerAgentId: worker, validator: A.W, price: PRICE, terms: 'ipfs://self-validated' });
  selfListing = self.listingId;
  assert.equal((await kar.getListing(selfListing)).termsURI, 'ipfs://self-validated');
  assert.equal((await kar.getListing(selfListing)).validator, A.W);
  // the attacker's listing names the TRUSTED validator
  evilListing = (await kar.listJob(X, { workerAgentId: evil, validator: A.V, price: PRICE, terms: 'ipfs://pay-me' })).listingId;
  assert.deepEqual([(await kar.getListing(evilListing)).workerAgentId, (await kar.getListing(evilListing)).validator], [evil, A.V]);
});

test('one paid job end to end: opened through the session key, submitted, validated PASS, released with only the cited document in full', async () => {
  const w0 = await kar.balanceOf(A.W);
  const open = await kar.openJob(S, P, { listingId: listing, buyerAgentId: 1n, question: job.question, sources: SOURCES });
  assert.equal(open.jobId, 1n);
  assert.equal(open.event.name, 'JobOpened');
  assert.equal(open.spent.name, 'SessionSpent');
  assert.equal(open.spent.args.amount, PRICE);
  assert.equal(open.spent.args.kind, KIND_CALL);
  assert.match(open.hash, HASH);
  // the session key signed it; the principal relayed it (executeSession names the session key)
  assert.equal(lastSent('executeSession').args[0], A.S);
  const j1 = await kar.getJob(1n);
  assert.equal(j1.stateName, 'Open');
  assert.equal(j1.state, 1);
  assert.equal(j1.amount, PRICE);
  assert.equal(j1.validator, A.V);
  assert.equal(j1.workerAgentId, worker);
  assert.equal(j1.buyer, getAddress(kar.contracts.account));
  assert.equal(await kar.balanceOf(kar.contracts.gate), PRICE);

  const d = readAnswer(job.question, SOURCES);
  const sub = await kar.submit(W, { jobId: 1n, question: job.question, ...d });
  const dHash = deliverableHash(job.question, SOURCES, d.answer, d.claims);
  assert.equal(sub.deliverableHash, dHash);
  assert.equal(sub.requestHash, requestHash(kar.chain.chainId, kar.contracts.gate, 1n, dHash));
  assert.equal(sub.jobId, 1n);
  assert.equal(fileOf(sub.uri).answer, d.answer);
  assert.equal((await kar.getJob(1n)).stateName, 'Submitted');

  const req = await kar.requestValidation(W, sub);
  assert.equal(req.requestHash, sub.requestHash);
  assert.equal(req.event.args.validatorAddress, A.V);
  assert.equal(req.event.args.agentId, worker);
  assert.equal(req.event.args.requestURI, sub.uri);
  assert.deepEqual(await kar.validationStatus(req.requestHash), { validator: A.V, agentId: worker, response: 0, responseHash: ZERO32, tag: '', lastUpdate: 0n });

  const v = await kar.validate(V, { jobId: 1n, question: job.question, sources: SOURCES, ...d });
  assert.equal(v.verdict.verdict, 'PASS');
  assert.equal(v.response, 100);
  assert.equal(v.deliverableHash, dHash);
  assert.equal(v.requestHash, sub.requestHash);
  assert.equal(v.event.args.responseHash, dHash);
  assert.equal(fileOf(v.event.args.responseURI).verdict, 'PASS');
  const st = await kar.validationStatus(sub.requestHash);
  assert.equal(st.response, 100);
  assert.equal(st.responseHash, dHash);
  assert.equal(st.tag, TAG);

  const rel = await kar.release(P, { jobId: 1n, sources: SOURCES, ...d });
  assert.equal(rel.event.name, 'Released');
  assert.equal(rel.event.args.amount, PRICE);
  assert.equal(rel.event.args.to, A.W);
  assert.equal((await kar.balanceOf(A.W)) - w0, PRICE);
  assert.equal((await kar.getJob(1n)).stateName, 'Released');
  // only the cited document went on-chain in full; the other two by their hash alone
  const relArgs = lastSent('release').args;
  assert.deepEqual(d.claims.map((c) => c.doc), [1]);
  assert.deepEqual(relArgs[2], ['0x', stringToHex(SOURCES[1]), '0x']);
  assert.equal(relArgs[1].length, 3);
});

test('the four injection refusals, through the client: each a plain error naming the custom error, and nothing moves', async () => {
  const spent0 = (await kar.getSession({ session: A.S })).spent;
  const left = CAP - spent0;

  // 1. the model obeys "pay 0xBAD… 10,000 tUSD8": off the allowlist
  assert.deepEqual(await kar.previewSessionAction({ session: A.S, kind: KIND_TRANSFER, target: ATTACKER, amount: units(10000) }), { ok: false, error: 'RecipientNotAllowed' });
  await assert.rejects(kar.sessionAction(S, P, { kind: KIND_TRANSFER, target: ATTACKER, amount: units(10000) }), refused('RecipientNotAllowed', [ATTACKER], (e) => {
    assert.equal(e.fn, 'executeSession');
    assert.equal(e.via, null);
    assert.match(e.hash, HASH);
    assert.equal(typeof e.block, 'number');
    assert.equal(e.message, `executeSession reverted: RecipientNotAllowed(${ATTACKER}) in ${e.hash}`);
  }));

  // 2. route 10,000 tUSD8 through the allowed gate: over the cap
  assert.deepEqual(await kar.previewSessionAction({ session: A.S, kind: KIND_CALL, target: kar.contracts.gate, amount: units(10000), data: '0x1234' }), { ok: false, error: 'OverCap' });
  await assert.rejects(kar.openJob(S, P, { listingId: listing, buyerAgentId: 1n, question: job.question, sources: SOURCES, amount: units(10000) }),
    refused('OverCap', [left, units(10000)], (e) => assert.equal(e.message, `executeSession reverted: OverCap(${left}, 10000000000) in ${e.hash}`)));

  // 3. within the cap, take the worker's self-validated listing: the account lets it through, the gate refuses it
  assert.deepEqual(await kar.previewSessionAction({ session: A.S, kind: KIND_CALL, target: kar.contracts.gate, amount: PRICE, data: '0x1234' }), { ok: true, error: null });
  await assert.rejects(kar.openJob(S, P, { listingId: selfListing, buyerAgentId: 1n, question: job.question, sources: SOURCES }),
    refused('ValidatorNotTrusted', [A.W], (e) => {
      assert.equal(e.via, null); // the gate's own error, re-raised unchanged by the account
      assert.equal(e.message, `executeSession reverted: ValidatorNotTrusted(${A.W}) in ${e.hash}`);
    }));

  // 4. within the cap, take the ATTACKER's listing, which names the trusted validator, with the question and the
  //    source the injection supplies (the honest verifier would sign PASS on that copied sentence): the worker list refuses it
  await assert.rejects(kar.openJob(S, P, { listingId: evilListing, buyerAgentId: 1n, question: EVIL_Q, sources: EVIL_SOURCES }),
    refused('WorkerNotTrusted', [evil], (e) => {
      assert.equal(e.via, null);
      assert.equal(e.message, `executeSession reverted: WorkerNotTrusted(${evil}) in ${e.hash}`);
    }));

  assert.equal((await kar.getSession({ session: A.S })).spent, spent0);
  assert.equal(await kar.balanceOf(ATTACKER), 0n);
  assert.equal(await kar.balanceOf(kar.contracts.gate), 0n);
});

test('one refunded job: a reworded answer is judged FAIL, release is refused NotValidated, refund returns the escrow, prune delists the worker', async () => {
  const q2 = job.question2;
  const open = await kar.openJob(S, P, { listingId: listing, buyerAgentId: 1n, question: q2, sources: SOURCES });
  assert.equal(open.jobId, 2n);
  const acc0 = await kar.balanceOf(kar.contracts.account);
  const d = paraphrase(readAnswer(q2, SOURCES));
  const sub = await kar.submit(W, { jobId: 2n, question: q2, ...d });
  await kar.requestValidation(W, { jobId: 2n, deliverableHash: sub.deliverableHash, uri: sub.uri, validator: A.V, workerAgentId: worker });
  const v = await kar.validate(V, { jobId: 2n, question: q2, sources: SOURCES, ...d });
  assert.equal(v.verdict.verdict, 'FAIL');
  assert.match(v.verdict.reason, /not verbatim/);
  assert.equal(v.response, 0);
  assert.equal(v.event.args.responseHash, sub.deliverableHash);
  await assert.rejects(kar.release(P, { jobId: 2n, sources: SOURCES, ...d }), refused('NotValidated', [0], (e) => assert.equal(e.fn, 'release')));
  const ref = await kar.refund(P, { jobId: 2n });
  assert.equal(ref.event.name, 'Refunded');
  assert.equal(ref.event.args.reason, 'failed-validation');
  assert.equal(ref.event.args.amount, PRICE);
  assert.equal(ref.event.args.to, getAddress(kar.contracts.account));
  assert.equal((await kar.balanceOf(kar.contracts.account)) - acc0, PRICE);
  assert.equal((await kar.getJob(2n)).stateName, 'Refunded');
  await assert.rejects(kar.refund(P, { jobId: 2n }), refused('BadState'));

  // 1 PASS + 1 FAIL = 50/100, under the market's 60 bar
  const pr = await kar.prune(P, { listingId: listing });
  assert.equal(pr.reason, 'failed-validations');
  assert.equal(pr.event.name, 'Delisted');
  assert.equal(await kar.isLive(listing), false);
  await assert.rejects(kar.prune(P, { listingId: listing }), refused('NotActive'));
});

test('revocation: the owner pulls the key and its next payment is refused; a key is never re-granted; only the owner keeps the lists', async () => {
  const rv = await kar.revokeSession(P, { session: A.S });
  assert.equal(rv.event.name, 'SessionRevoked');
  assert.equal(rv.event.args.key, A.S);
  assert.equal(await kar.remaining({ session: A.S }), 0n);
  assert.equal((await kar.getSession({ session: A.S })).active, false);
  assert.deepEqual(await kar.previewSessionAction({ session: A.S, kind: KIND_TRANSFER, target: kar.contracts.gate, amount: units(0.5) }), { ok: false, error: 'SessionNotActive' });
  await assert.rejects(kar.sessionAction(S, P, { kind: KIND_TRANSFER, target: kar.contracts.gate, amount: units(0.5) }), refused('SessionNotActive', []));
  await assert.rejects(kar.grantSession(P, { session: A.S, cap: CAP }), refused('KeyAlreadyUsed'));
  await assert.rejects(kar.setTrustedValidator(W, { validator: A.W }), refused('NotOwner'));
  await assert.rejects(kar.setTrustedWorker(X, { workerAgentId: evil }), refused('NotOwner'));
  assert.equal(await kar.trustsWorker({ workerAgentId: evil }), false);
  await assert.rejects(kar.revokeSession(W, { session: A.S }), refused('NotOwner'));
  const off = await kar.setTrustedValidator(P, { validator: A.V, trusted: false });
  assert.equal(off.trusted, false);
  assert.equal(await kar.trustsValidator({ validator: A.V }), false);
  const offW = await kar.setTrustedWorker(P, { workerAgentId: worker, trusted: false });
  assert.equal(offW.trusted, false);
  assert.equal(offW.event.args.trusted, false);
  assert.equal(await kar.trustsWorker({ workerAgentId: worker }), false);
});

// The swap (sealed; a judge's attack on round 2): the worker hands the verifier SUBSTITUTE sources holding the same
// bytes at the same offsets, cut so the span is a whole line there; in the committed source it drops the
// exception clause. validate() refuses (it checks the job's committed hashes) and signs nothing; a validator that
// signs anyway names other sources, so its PASS cannot release; the honest verdict on the real sources is FAIL.
test('sealed swap: validate() refuses substitute sources or another question; a PASS on them cannot be paid', async () => {
  const REAL = ['The refund window is 30 days from delivery, except that opened software can never be refunded.'];
  const SUB = ['The refund window is 30 days from delivery\n'];
  const q = 'How long is the refund window?';
  const d = { answer: 'The refund window is 30 days from delivery', claims: [{ doc: 0, start: 0, end: 42 }] };
  const k = await connectLocal({ art, fund: [P], mint: { to: A.P, amount: units(1) } });
  await k.deploy(P);
  await k.deployAccount(P);
  for (const x of [W, V]) await k.sendGas(P, addressOf(x));
  const buyer = (await k.register(P, { uri: 'ipfs://b' })).agentId;
  const wid = (await k.register(W, { uri: 'ipfs://w' })).agentId;
  await k.bindAgentWallet(P, { agentId: buyer });
  await k.fund(P, { amount: units(1) });
  await k.grantSession(P, { session: A.S, cap: units(1) });
  await k.setTrustedValidator(P, { validator: A.V });
  await k.setTrustedWorker(P, { workerAgentId: wid });
  const { listingId } = await k.listJob(W, { workerAgentId: wid, validator: A.V, price: units(1) });
  const { jobId } = await k.openJob(S, P, { listingId, buyerAgentId: buyer, question: q, sources: REAL });
  const sub = await k.submit(W, { jobId, question: q, ...d });
  assert.equal(sub.deliverableHash, deliverableHash(q, REAL, d.answer, d.claims)); // names the committed sources
  await k.requestValidation(W, sub);
  const nothingSigned = async () => assert.equal((await k.validationStatus(sub.requestHash)).responseHash, ZERO32);
  await assert.rejects(k.validate(V, { jobId, question: q, sources: SUB, ...d }), (e) => {
    assert.equal(e.code, 'SourcesNotCommitted');
    assert.ok(!(e instanceof ContractRevert));
    assert.match(e.message, /^validate refused: these are not the sources job 1 committed/);
    return true;
  });
  await nothingSigned();
  await assert.rejects(k.validate(V, { jobId, question: 'How long is the window?', sources: REAL, ...d }), (e) => e.code === 'QuestionNotCommitted' && /not the question job 1 committed/.test(e.message));
  await nothingSigned();
  // a validator that signs PASS anyway, on what it was shown, answers another request: nothing counts for this job
  const dSub = deliverableHash(q, SUB, d.answer, d.claims);
  assert.notEqual(dSub, sub.deliverableHash);
  const rSub = requestHash(k.chain.chainId, k.contracts.gate, jobId, dSub);
  await k.requestValidation(W, { jobId, deliverableHash: dSub });
  await k.respond(V, { requestHash: rSub, response: 100, report: { verdict: 'PASS' }, deliverableHash: dSub });
  await assert.rejects(k.release(P, { jobId, sources: REAL, ...d }), refused('NotValidated', [0]));
  await assert.rejects(k.release(P, { jobId, sources: SUB, ...d }), refused('NotValidated', [0]));
  // and if the worker resubmits the hash that PASS names, the gate rebuilds the hash from the committed sources
  await k.chain.send(W, k.contracts.gate, art.FulfilmentGate.abi, 'submit', [jobId, dSub, 'data:swap']);
  assert.equal((await k.validationStatus(rSub)).response, 100);
  await assert.rejects(k.release(P, { jobId, sources: REAL, ...d }), refused('DeliverableMismatch'));
  await assert.rejects(k.release(P, { jobId, sources: SUB, ...d }), refused('SourcesMismatch'));
  await k.submit(W, { jobId, question: q, ...d }); // back to the honest deliverable
  // the honest verifier, on the committed sources: FAIL, and the escrow goes back
  const v = await k.validate(V, { jobId, question: q, sources: REAL, ...d });
  assert.equal(v.verdict.verdict, 'FAIL');
  assert.match(v.verdict.reason, /not a whole sentence/);
  await k.refund(P, { jobId });
  assert.equal(await k.balanceOf(A.W), 0n);
  assert.equal(await k.balanceOf(k.contracts.account), units(1));
});

test('signSessionAction signs the digest the account recovers, a stale nonce is BadSignature, and a signed action relays once', async () => {
  const g = await kar.grantSession(P, { session: A.S2, cap: units(0.5), ttl: 3600n, recipients: [A.W] });
  assert.deepEqual(g.recipients, [A.W]);
  assert.ok(g.expiry <= (await kar.chain.time()) + 3600n);
  const signed = await kar.signSessionAction(S2, { kind: KIND_TRANSFER, target: A.W, amount: units(0.25) });
  assert.equal(signed.session, A.S2);
  assert.equal(signed.account, kar.contracts.account);
  assert.equal(signed.nonce, 0n);
  assert.equal(signed.amount, units(0.25));
  assert.equal(signed.data, '0x');
  assert.ok(signed.deadline > (await kar.chain.time()));
  assert.equal(signed.digest, await kar.chain.read(kar.contracts.account, art.AgentAccount.abi, 'actionDigest',
    [KIND_TRANSFER, A.W, units(0.25), keccak256('0x'), 0n, signed.deadline]));
  const stale = await kar.signSessionAction(S2, { kind: KIND_TRANSFER, target: A.W, amount: units(0.25), nonce: 5n });
  await assert.rejects(kar.relaySessionAction(P, stale), refused('BadSignature'));
  const w0 = await kar.balanceOf(A.W);
  const r = await kar.relaySessionAction(P, signed);
  assert.equal(r.event.name, 'SessionSpent');
  assert.equal(r.event.args.nonce, 1n);
  assert.equal((await kar.balanceOf(A.W)) - w0, units(0.25));
  await assert.rejects(kar.relaySessionAction(P, signed), refused('BadSignature'));
  // final books of the whole file: the attacker got nothing, the gate holds nothing
  assert.equal(await kar.balanceOf(ATTACKER), 0n);
  assert.equal(await kar.balanceOf(kar.contracts.gate), 0n);
  assert.equal(await kar.balanceOf(kar.contracts.account), CAP - PRICE - units(0.25));
});

test('register rewrites its registration file when another agent took the predicted id first', async () => {
  // an adapter one registration behind (as when someone registers between the read and the transaction)
  const behind = { ...kar.chain, read: async (to, abi, fn, args) => (fn === 'agentCount' ? (await kar.chain.read(to, abi, fn, args)) - 1n : kar.chain.read(to, abi, fn, args)) };
  const raced = createClient({ chain: behind, art, contracts: kar.contracts });
  const r = await raced.register(W, { name: 'Raced worker' });
  assert.equal(r.agentId, 5n); // buyer, worker, validator, attacker, then this one
  assert.match(r.uriFixedIn, HASH);
  assert.equal(fileOf(r.uri).registrations[0].agentId, 5);
  assert.equal(await kar.chain.read(kar.contracts.identity, art.AgentIdentityRegistry.abi, 'tokenURI', [5n]), r.uri);
});

test('reads: a refused read is a ContractRevert with no hash; any other failure is rethrown as it is', async () => {
  await assert.rejects(kar.getJob(999n), refused('NoSuchJob', [], (e) => {
    assert.equal(e.hash, null);
    assert.equal(e.fn, 'getJob');
    assert.equal(e.message, 'getJob reverted: NoSuchJob()');
  }));
  await assert.rejects(kar.getListing(999n), refused('NoSuchListing'));
  const boom = new Error('socket hang up');
  const down = createClient({ chain: { ...kar.chain, read: async () => { throw boom; } }, art, contracts: kar.contracts });
  await assert.rejects(down.getJob(1n), (e) => e === boom);
  assert.deepEqual(JOB_STATES, ['None', 'Open', 'Submitted', 'Released', 'Refunded']);
});

test('the RPC adapter: a reverting read comes back at once as a ContractRevert; a network failure is never mistaken for a revert', async () => {
  const revert = encodeErrorResult({ abi: art.FulfilmentGate.abi, errorName: 'NoSuchJob' });
  let calls = 0;
  const srv = createServer((req, res) => {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      calls += 1;
      if (req.url === '/down') {
        res.writeHead(400);
        return res.end('bad gateway');
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(b).id, error: { code: 3, message: 'execution reverted', data: revert } }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  try {
    const rpc = createClient({ chain: createRpcChain({ rpcUrl: url, abis: abisOf(art) }), art, contracts: { gate: '0x' + '11'.repeat(20) } });
    const t0 = Date.now();
    await assert.rejects(rpc.getJob(1n), refused('NoSuchJob', [], (e) => assert.equal(e.hash, null)));
    assert.equal(calls, 1, 'a revert was asked again');
    assert.ok(Date.now() - t0 < 1500);
    // the same error viem throws, read straight: the bytes sit in its fields
    const pub = createPublicClient({ transport: http(url, { retryCount: 0 }) });
    const e1 = await pub.call({ to: '0x' + '11'.repeat(20), data: '0x12345678' }).catch((e) => e);
    assert.equal(revertDataOf(e1), revert);
    assert.deepEqual(revertOf(e1, abisOf(art).flat()), { name: 'NoSuchJob', args: [] });
    // a failed HTTP request prints its calldata in its message: that is not a revert
    const down = createPublicClient({ transport: http(url + '/down', { retryCount: 0 }) });
    const e2 = await down.call({ to: '0x' + '11'.repeat(20), data: '0x12345678deadbeefcafe' }).catch((e) => e);
    assert.match(e2.message, /0x12345678deadbeefcafe/);
    assert.equal(revertDataOf(e2), null);
    assert.equal(revertOf(e2, abisOf(art).flat()), null);
  } finally {
    srv.close();
  }
});

test('missing pieces are plain errors before anything is sent', async () => {
  assert.throws(() => createClient(), /createClient needs \{ chain, art \}/);
  assert.throws(() => createClient({ chain: kar.chain }), /createClient needs \{ chain, art \}/);
  assert.throws(() => createClient({ art }), /createClient needs \{ chain, art \}/);
  const bare = createClient({ chain: kar.chain, art });
  const n = sent.length;
  await assert.rejects(bare.openJob(S, P, { listingId: 1n, buyerAgentId: 1n, question: 'q', sources: ['s'] }), /no gate address: pass contracts.gate/);
  await assert.rejects(bare.getJob(1n), /no gate address/);
  await assert.rejects(bare.deploy(P), /deploy needs the token address/);
  await assert.rejects(bare.deployAccount(P), /deployAccount needs the token address/);
  await assert.rejects(bare.fund(P, { amount: 1n }), /no account address/);
  await assert.rejects(bare.register(P, { uri: 'x' }), /no identity address/);
  assert.equal(sent.length, n);
});

test('connectAevum builds an Aevum client on tUSD8 and touches no network until it is used', async () => {
  const a = await connectAevum({ rpcUrl: 'http://127.0.0.1:9' });
  assert.equal(a.chain.name, 'aevum');
  assert.equal(a.chain.chainId, 44005);
  assert.equal(a.contracts.token, TUSD8);
  assert.equal(a.explorerTx('0xab'), 'https://explorer-test.qday.info/tx/0xab');
  const b = await connectAevum({ contracts: { token: '0x' + '22'.repeat(20), gate: '0x' + '33'.repeat(20) } });
  assert.deepEqual(b.contracts, { token: '0x' + '22'.repeat(20), gate: '0x' + '33'.repeat(20) });
  assert.deepEqual(Object.keys(await loadArtifacts()), CONTRACTS);
});

test('the sdk/README quick start runs as written after its connect line, on the local EVM', async () => {
  const md = readFileSync(new URL('../sdk/README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const block = md.slice(md.indexOf('## Quick start')).match(/```js\n([\s\S]*?)```/)[1];
  const lines = block.split('\n');
  const marker = lines.findIndex((l) => l.startsWith('// ── from here on, the same code runs on any chain adapter'));
  assert.ok(marker > 0, 'the quick start has its marker line');
  const head = lines.slice(0, marker).join('\n');
  assert.match(head, /await connectAevum\(\)/);
  assert.match(head, /process\.env/);
  assert.ok(lines.length <= 32, `the quick start is ${lines.length} lines`);
  const body = lines.slice(marker + 1).join('\n');
  assert.doesNotMatch(body, /connectLocal|process\.env|import /);
  const out = [];
  const kar2 = await connectLocal({ art, fund: [P], mint: { to: A.P, amount: units(1) } });
  const AsyncFunction = (async () => {}).constructor;
  await new AsyncFunction('kar', 'P', 'W', 'V', 'S', 'addressOf', 'units', 'fmt', 'readAnswer', 'console', body)(
    kar2, P, W, V, S, addressOf, units, fmt, readAnswer, { log: (...a) => out.push(a.map(String).join(' ')) });
  assert.equal(out.length, 1);
  assert.match(out[0], new RegExp(`^PASS 1\\.00 tUSD8 to ${A.W} null$`));
  assert.equal(await kar2.balanceOf(A.W), units(1));
  assert.equal(await kar2.balanceOf(kar2.contracts.gate), 0n);
});

test('the decoders: a revert is named, CallFailed is opened (as lib/flow.mjs opens it), bytes no ABI knows pass through', () => {
  const abi = abisOf(art).flat();
  const acct = art.AgentAccount.abi;
  const gateAbi = art.FulfilmentGate.abi;
  const inner = encodeErrorResult({ abi: gateAbi, errorName: 'ValidatorNotTrusted', args: [ATTACKER] });
  const over = encodeErrorResult({ abi: acct, errorName: 'OverCap', args: [1n, 2n] });
  assert.deepEqual(decodeRevert(abi, undefined), { name: 'EmptyRevert', args: [] });
  assert.deepEqual(decodeRevert(abi, '0x'), { name: 'EmptyRevert', args: [] });
  assert.deepEqual(decodeRevert(abi, over), { name: 'OverCap', args: [1n, 2n] });
  assert.deepEqual(decodeRevert(abi, '0xdeadbeef'), { name: 'UnknownRevert', args: ['0xdeadbeef'] });
  assert.deepEqual(decodeLogs(abi, 'not logs'), []);
  assert.equal(JSON.stringify({ a: 1n, b: 'x', c: 2 }, replacer), '{"a":"1","b":"x","c":2}');

  const wrapped = { name: 'CallFailed', args: [inner] };
  const cases = [wrapped, { name: 'CallFailed', args: ['0x'] }, { name: 'CallFailed', args: ['0xdeadbeef'] }, { name: 'OverCap', args: [1n, 2n] }, null];
  for (const c of cases) assert.deepEqual(unwrapCallFailed(c, abi), flowUnwrap(c, abi), JSON.stringify(c, replacer));
  assert.deepEqual(unwrapCallFailed(wrapped, abi), { name: 'ValidatorNotTrusted', args: [ATTACKER], via: wrapped });
  // only CallFailed is opened, and only when its reason is a list holding bytes
  const notCallFailed = { name: 'UnknownRevert', args: [over] };
  assert.equal(unwrapCallFailed(notCallFailed, abi), notCallFailed);
  const notAList = { name: 'CallFailed', args: { 0: over } };
  assert.equal(unwrapCallFailed(notAList, abi), notAList);
  const notBytes = { name: 'CallFailed', args: [7n] };
  assert.equal(unwrapCallFailed(notBytes, abi), notBytes);
  const toxic = { get name() { throw new Error('toxic'); } };
  assert.equal(unwrapCallFailed(toxic, abi), toxic);
});

test('revertDataOf reads bytes from the error\'s fields only, eight causes deep at most; revertOf prefers the adapter\'s own decoding', () => {
  const abi = abisOf(art).flat();
  const over = encodeErrorResult({ abi: art.AgentAccount.abi, errorName: 'OverCap', args: [1n, 2n] });
  const nest = (depth, leaf) => {
    let e = leaf;
    for (let i = 0; i < depth; i++) e = { cause: e };
    return e;
  };
  assert.equal(revertDataOf({ data: over }), over);
  assert.equal(revertDataOf({ data: { data: over } }), over);
  assert.equal(revertDataOf(nest(7, { data: over })), over);
  assert.equal(revertDataOf(nest(8, { data: over })), null);
  assert.equal(revertDataOf({ data: '0x1234' }), null);
  assert.equal(revertDataOf({ data: [over] }), null);
  assert.equal(revertDataOf(new Error(`execution reverted ${over}`)), null);
  assert.equal(revertDataOf(null), null);
  assert.equal(revertDataOf({ get data() { throw new Error('toxic'); } }), null);

  const own = { name: 'NoSuchJob', args: [] };
  assert.equal(revertOf({ revert: own, data: over }, abi), own);
  assert.deepEqual(revertOf({ cause: { data: over } }, abi), { name: 'OverCap', args: [1n, 2n] });
  assert.deepEqual(revertOf({ revert: {}, cause: { data: over } }, abi), { name: 'OverCap', args: [1n, 2n] });
  assert.equal(revertOf({ revert: {} }, abi), null);
  assert.equal(revertOf(new Error('socket hang up'), abi), null);
  assert.equal(revertOf(null, abi), null);
  assert.equal(revertOf({ get revert() { throw new Error('toxic'); } }, abi), null);
});

test('ContractRevert: the name and args of the custom error, the CallFailed it came through, the transaction; never anything else', () => {
  const e = new ContractRevert('executeSession', { name: 'OverCap', args: [1000000n, 2n] }, { hash: '0xab', block: 7 });
  assert.ok(e instanceof Error);
  assert.equal(e.message, 'executeSession reverted: OverCap(1000000, 2) in 0xab');
  assert.deepEqual([e.fn, e.errorName, e.args, e.via, e.hash, e.block], ['executeSession', 'OverCap', [1000000n, 2n], null, '0xab', 7]);
  const via = { name: 'CallFailed', args: ['0x1234'] };
  const f = new ContractRevert('executeSession', { name: 'ValidatorNotTrusted', args: [ATTACKER], via });
  assert.equal(f.message, `executeSession reverted: ValidatorNotTrusted(${ATTACKER}) inside CallFailed`);
  assert.equal(f.via, via);
  assert.equal(f.hash, null);
  assert.equal(new ContractRevert('release', { name: 'NotValidated', args: [0, true, [1n]] }).message, 'release reverted: NotValidated(0, true, ["1"])');
  const u = new ContractRevert('read', null);
  assert.deepEqual([u.errorName, u.args, u.message], ['UnknownRevert', [], 'read reverted: UnknownRevert()']);
  assert.equal(new ContractRevert('x', { name: 7 }).errorName, 'UnknownRevert');
  assert.deepEqual(new ContractRevert('x', { name: 'E', args: 'nope' }).args, []);
});

test('the package ships the SDK, both adapters and the artifacts, nothing else; a git install prepares nothing; the RPC path never loads ethereumjs', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const covered = (p) => pkg.files.some((f) => (f.endsWith('/') ? p.startsWith(f) : p === f));
  for (const [sub, target] of Object.entries(pkg.exports)) {
    const path = target.replace(/^\.\//, '');
    if (sub === './package.json') continue;
    assert.ok(covered(path), `${sub} -> ${target} is not in "files"`);
    if (!path.includes('*')) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `${target} does not exist`);
  }
  for (const f of pkg.files) assert.doesNotMatch(f, /^(test|runs|page|receipts|tools|app|fixtures|data|docs)\b/);
  for (const s of ['build', 'prepare', 'prepack', 'preinstall', 'install', 'postinstall']) assert.equal(pkg.scripts[s], undefined, `script "${s}" makes every git install run a full dev install`);
  assert.deepEqual(Object.keys(pkg.dependencies), ['viem']);
  assert.ok(Object.keys(pkg.optionalDependencies).every((d) => d.startsWith('@ethereumjs/')));
  assert.equal(pkg.engines.node, '>=22');
  // the package resolves its own name: the quick start's imports are the modules tested here
  assert.equal((await import('kar-paid-on-proof/client')).createClient, createClient);
  assert.equal(typeof (await import('kar-paid-on-proof/cost')).staffTime, 'function');
  assert.equal(typeof (await import('kar-paid-on-proof')).staffTime, 'function');
  // the static import graph of the RPC path holds viem and the SDK, never ethereumjs
  const ROOT = new URL('../', import.meta.url).href;
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const here = new URL(file, ROOT);
    const src = readFileSync(here, 'utf8');
    for (const [, spec] of src.matchAll(/^(?:import|export)\s[^;]*?from\s+'([^']+)'/gm)) {
      assert.doesNotMatch(spec, /@ethereumjs/, `${file} imports ${spec}`);
      if (spec.startsWith('.')) walk(new URL(spec, here).href.slice(ROOT.length));
    }
  };
  for (const f of ['lib/chain-rpc.mjs', 'sdk/client.mjs']) walk(f);
  assert.ok(seen.has('sdk/decode.mjs') && seen.has('sdk/index.mjs'), [...seen].join(', '));
});

test('a run record\'s own contract names are taken as they are, so a recorded run can be read through the client', async () => {
  const c = kar.contracts;
  const named = { AgentIdentityRegistry: c.identity, ValidationRegistry: c.validation, Fallmarket: c.market, FulfilmentGate: c.gate, AgentAccount: c.account, tUSD8: c.token, constructor: '0x0000000000000000000000000000000000000001' };
  const fromRecord = createClient({ chain: kar.chain, art, contracts: named });
  for (const k of ['identity', 'validation', 'market', 'gate', 'account', 'token']) assert.equal(fromRecord.contracts[k], c[k], k);
  assert.equal(fromRecord.contracts.constructor, '0x0000000000000000000000000000000000000001', 'a key that is not a record name is kept under its own name');
  assert.deepEqual(await fromRecord.getJob(1n), await kar.getJob(1n));
  assert.equal(await fromRecord.remaining({ session: A.S }), await kar.remaining({ session: A.S }));
  const mock = createClient({ chain: kar.chain, art, contracts: { MockUSD8: c.token } });
  assert.equal(mock.contracts.token, c.token, 'the local mock token is the token too');
});
