# Sovereign Agent Payments SDK

The SDK of [Kar Paid-on-Proof](https://sjgant80-hub.github.io/kar-paid-on-proof/): everything a third party needs to
pay its own AI agents only on proof, on QDay Aevum testnet (chain 44005, tUSD8) or on an in-process EVM.

It is four layers, each usable without the next:

| Layer | Import | What it is |
|---|---|---|
| Kernels | `kar-paid-on-proof` | three pure functions that never throw: `verifyDeliverable` (the DocDec verifier rule), `readAnswer` (the copy-only worker), `checkSessionAction` + `screenInjection` (the session key's wall, previewed, and the injection tripwire); plus `staffTime` (the cost case, also at `kar-paid-on-proof/cost`) |
| Hashes and typed data | `kar-paid-on-proof` | `docHash`, `sourcesRoot`, `questionHash`, `deliverableHash`, `requestHash`, byte for byte what the contracts compute; `releaseArgs` (only cited documents in full), `verdictArgs` (responseHash = deliverable hash); EIP-712 `sessionActionTypedData` and `agentWalletTypedData`; the ERC-8004 `registrationFile`; the `AEVUM` network config and the `TUSD8` address |
| Client | `kar-paid-on-proof/client` | the five contracts as plain calls: one function per step of a job, each returning the transaction hash and the decoded result, each refusal a plain error naming the contract's custom error |
| Chains | `kar-paid-on-proof/rpc`, `kar-paid-on-proof/local` | the two adapters the client drives: Aevum over HTTPS (viem, legacy transactions), and an in-process Shanghai EVM (ethereumjs) for offline runs and tests |

The contracts' ABIs and exact bytecode are in `artifacts/*.json` (`kar-paid-on-proof/artifacts/<Name>.json`), and their
Solidity source in `contracts/`.

## Install

Node 22 or newer.

```bash
npm i github:sjgant80-hub/kar-paid-on-proof
```

The install holds `sdk/`, the two chain adapters, `artifacts/`, `contracts/` and the licence files: no tests, no
recorded runs, no page. Its one dependency is `viem`. The local EVM's `@ethereumjs` packages are optional
dependencies: installed by default, left out with `npm i --omit=optional` (then everything but `connectLocal` and
`kar-paid-on-proof/local` still works).

## Read the recorded testnet run (no keys, nothing sent)

A run's record names its contracts as the contracts call themselves, and the client takes those names as they are:

```js
import { readFileSync } from 'node:fs';
import { connectAevum } from 'kar-paid-on-proof/client';

const run = JSON.parse(readFileSync('runs/aevum.json', 'utf8'));   // from a clone of this repository
const kar = await connectAevum({ contracts: run.contracts });
console.log(await kar.trustsValidator({ validator: run.roles.validator }));   // true: the owner trusts the DocDec verifier
console.log(await kar.trustsValidator({ validator: run.roles.worker }));      // false: a worker that validates itself
console.log(await kar.getJob(1n));                                            // job 1, state 3 (JOB_STATES[3] = 'Released')
console.log(await kar.remaining({ session: run.roles.session }));             // 0n: the key was revoked
```

## Quick start: one paid job on Aevum

Use your own **test** keys, never a real one: four fresh private keys (for example from viem's
`generatePrivateKey()`), in the environment. `KAR_PRINCIPAL_KEY` needs about 0.1 tQDAY and 1 tUSD8 from the faucet
(https://faucet.qday.info/en); the other three start empty. tQDAY and tUSD8 have no monetary value.

```js
import { connectAevum, addressOf, units, fmt, readAnswer } from 'kar-paid-on-proof/client';
const { KAR_PRINCIPAL_KEY: P, KAR_WORKER_KEY: W, KAR_VALIDATOR_KEY: V, KAR_SESSION_KEY: S } = process.env; // TEST keys
const kar = await connectAevum();                                       // chain 44005 over HTTPS; token = tUSD8
// ── from here on, the same code runs on any chain adapter ──
await kar.deploy(P);                                                    // your own registries, Fallmarket and gate
await kar.deployAccount(P);                                             // the buyer agent's smart account; P owns it
for (const k of [W, V]) await kar.sendGas(P, addressOf(k));             // 0.02 tQDAY each; S never pays gas
const buyer = (await kar.register(P, { name: 'My buyer agent' })).agentId;
const worker = (await kar.register(W, { name: 'My worker agent' })).agentId;
await kar.bindAgentWallet(P, { agentId: buyer });                       // agentWallet = the account (ERC-1271)
await kar.fund(P, { amount: units(1) });                                // 1 tUSD8 into the account
await kar.grantSession(P, { session: addressOf(S), cap: units(1) });    // S may pay only the gate, for 24 h
await kar.setTrustedValidator(P, { validator: addressOf(V) });          // the owner, not the agent, picks validators
await kar.setTrustedWorker(P, { workerAgentId: worker });               // ...and the workers the account may buy from
const { listingId } = await kar.listJob(W, { workerAgentId: worker, validator: addressOf(V), price: units(1) });
const question = 'What must the agentURI resolve to?';
const sources = ['Fees are due in thirty days.', 'The agentURI MUST resolve to the registration file.'];
const { jobId } = await kar.openJob(S, P, { listingId, buyerAgentId: buyer, question, sources }); // S signs, P relays
const deliverable = readAnswer(question, sources);                      // a copied sentence and its byte offsets
const submitted = await kar.submit(W, { jobId, question, ...deliverable });
await kar.requestValidation(W, submitted);                              // asks the listing's validator
const { verdict } = await kar.validate(V, { jobId, question, sources, ...deliverable }); // DocDec rule, signed
const paid = await kar.release(P, { jobId, sources, ...deliverable });  // only the cited document goes on-chain
console.log(verdict.verdict, fmt(paid.event.args.amount), 'tUSD8 to', paid.event.args.to, kar.explorerTx(paid.hash));
```

Save it as `quickstart.mjs` and run `node --env-file=.env quickstart.mjs` (a git-ignored `.env` holding the four test
keys). It sends about 20 transactions and prints `PASS 1.00 tUSD8 to 0x… https://explorer-test.qday.info/tx/0x…`.
Offline, import `connectLocal` instead of `connectAevum` and swap the connect line for
`const kar = await connectLocal({ fund: [P], mint: { to: addressOf(P), amount: units(1) } });`: the rest runs
unchanged, with no network and no funds, and `test/client.test.mjs` runs this very block that way on every `npm test`.

## API

`kar-paid-on-proof/client`. Keys are hex private keys passed per call (`P`, `W`, `V`, `S` above): the client signs
with them and hands them to the adapter; it never keeps, logs or prints one. Amounts are tUSD8 base units
(6 decimals: `units(1)` is 1 tUSD8). `account` defaults to the account `deployAccount` made.

Every write sends one transaction and resolves to `{ hash, block, gasUsed, events, event }` plus the result named
below. A refusal rejects with `ContractRevert`: `.errorName` and `.args` are the contract's custom error (for example
`OverCap` with `[remaining, requested]`), `.hash` the reverted transaction (`null` for a read). A refusal from inside
a session key's call is the target's own error, re-raised unchanged by the account (the gate's `ValidatorNotTrusted`
or `WorkerNotTrusted`, say); `.via` is the `CallFailed` wrapper only for the account deployed in the first two Aevum
runs, which wrapped it.

**Connect**

| Function | What it does |
|---|---|
| `connectAevum({ rpcUrl?, art?, contracts? })` | a client on QDay Aevum testnet over HTTPS; `contracts.token` defaults to `TUSD8` |
| `connectLocal({ fund?, mint?, art?, contracts? })` | a client on an in-process Shanghai EVM; `fund` keys get gas, `mint` deploys a local stand-in for tUSD8 |
| `createClient({ chain, art, contracts? })` | a client over any adapter with the interface `chainId, send, read, deploy, sendValue, time` |
| `loadArtifacts()` · `abisOf(art)` · `addressOf(key)` | the package's ABIs and bytecode (Node) · the ABI list an adapter decodes with · a key's address |

**Set up** (owner)

| Function | Resolves to |
|---|---|
| `deploy(key, { token? })` | deploys AgentIdentityRegistry, ValidationRegistry, Fallmarket and FulfilmentGate; `{ contracts, hashes }` |
| `deployAccount(key, { owner?, token? })` | deploys an AgentAccount owned by `owner` (default: the key); `{ hash, account }` |
| `sendGas(key, to, amount?)` | native gas to an address (default: the adapter's float, 0.02 tQDAY on Aevum) |
| `fund(key, { to?, amount })` | tUSD8 to the account (or `to`); `{ hash, balance }` |
| `register(key, { name, description?, services? } \| { uri })` | an ERC-8004 identity; `{ agentId, uri }` (the registration file names its own id) |
| `bindAgentWallet(key, { agentId, wallet?, signerKey? })` | binds the account as the agent's `agentWallet` by EIP-712 + ERC-1271; `{ wallet }` |
| `grantSession(key, { session, cap, expiry? \| ttl?, recipients? })` | scopes a session key: cap, expiry (default 24 h), allowlist (default: only the gate) |
| `setTrustedValidator(key, { validator, trusted? })` | the owner's list of validators whose verdict the account pays on |
| `setTrustedWorker(key, { workerAgentId, trusted? })` | the owner's list of workers (ERC-8004 agent ids) the account may buy from, even on a listing that names a trusted validator |
| `revokeSession(key, { session })` | kills a session key at once |

**The agent's session key**

| Function | Resolves to |
|---|---|
| `signSessionAction(sessionKey, { kind, target, amount, data?, nonce?, deadline? })` | a signed action, no transaction: `{ digest, signature, nonce, deadline, … }` |
| `relaySessionAction(relayerKey, signed)` | `executeSession`: anyone relays and pays the gas; `{ event: SessionSpent }` |
| `sessionAction(sessionKey, relayerKey, action)` | sign, then relay |
| `previewSessionAction({ session, kind, target, amount, data?, deadline? })` | what the account's wall will say, before sending: `{ ok, error }` |
| `openJob(sessionKey, relayerKey, { listingId, buyerAgentId, question, sources })` | takes a listing through the session key (`KIND_CALL` to the gate), escrowing its price; `{ jobId }` |

**The job**

| Function | Resolves to |
|---|---|
| `listJob(workerKey, { workerAgentId, validator, price, terms?, expiry? \| ttl? })` | a Fallmarket listing; `{ listingId }` |
| `submit(workerKey, { jobId, question, answer, claims })` | the worker's deliverable, its hash naming the job's committed sources (read from the chain); `{ deliverableHash, requestHash, uri }` |
| `requestValidation(workerKey, { jobId, deliverableHash, uri? })` | an ERC-8004 validation request to the job's own validator; `{ requestHash }` |
| `validate(validatorKey, { jobId, question, sources, answer, claims })` | refuses (signs nothing) unless the question and sources hash to the ones the job committed; then runs the DocDec rule and signs PASS 100 or FAIL 0 for exactly that deliverable; `{ verdict }` |
| `respond(validatorKey, { requestHash, response, report, deliverableHash })` | a validator's own verdict, `responseHash` = the deliverable hash |
| `release(key, { jobId, sources, answer, claims, all? })` | pays the worker on PASS plus the on-chain verbatim re-check; only cited documents in full; `{ event: Released }` |
| `refund(key, { jobId })` | returns the escrow after a FAIL verdict or the deadline; `{ event: Refunded }` |
| `prune(key, { listingId })` | delists an expired listing, or a worker whose answered validations average under 60/100 |

**Reads**

| Function | Returns |
|---|---|
| `getJob(jobId)` | the gate's job record, with `stateName` (`Open`, `Submitted`, `Released`, `Refunded`) |
| `getListing(listingId)` · `isLive(listingId)` | the listing (`workerAgentId, validator, price, expiry, active, termsURI`) · whether it can be taken |
| `getSession({ session })` · `remaining({ session })` | `{ cap, spent, expiry, nonce, active }` · what the key may still spend (0 once revoked or expired) |
| `isAllowed({ session, recipient })` · `trustsValidator({ validator })` · `trustsWorker({ workerAgentId })` | the allowlist · the two trust lists |
| `validationStatus(requestHash)` · `agentWallet(agentId)` · `balanceOf(address)` | the ERC-8004 verdict record · the agent's payment wallet · tUSD8 balance |
| `explorerTx(hash)` | the transaction's page on the Aevum explorer (`null` on the local EVM) |

`kar-paid-on-proof/decode` holds the decoders the adapters and the client share (`decodeRevert`, `decodeLogs`,
`unwrapCallFailed`, `revertOf`, `ContractRevert`).

## Limits

- **What a release proves.** That the answer's words sit at their cited byte offsets in the sources the buyer
  committed to, and that the job's validator signed PASS for that exact deliverable. Not that the answer is the best
  one, that the sources are true, or that the worker understood them. `validate` runs the DocDec rule; its on-question
  half is a keyword check (the copied words must hold at least half of the question's key terms), signed and
  attributable but not re-run on-chain. Only the verbatim half is.
- **A validator is only as good as the validator.** A worker names its listing's validator and may name itself; the
  gate refuses such a job only because the buyer's account does not trust that validator. Keep the trust list short.
- **Release puts the cited documents on-chain as calldata.** Confidential sources need a permissioned deployment.
- **A refused write is still sent.** The client sends every write and turns a revert into `ContractRevert`, the way
  the flow records its refusals, so on Aevum a refused call is a mined, reverted transaction that spends its gas (the
  adapter caps it at 400,000). Call `previewSessionAction` or the reads first if you would rather not.
- **Use a deployment built from these artifacts.** The client speaks this repository's ABIs. A deployment from an
  older commit can differ (the release arguments and the trust list changed after the first Aevum run), and the
  client does not compare bytecode: deploy your own with `deploy`, or check the record's commit before passing
  addresses to `createClient`.
- **Keys live in memory.** The client keeps no key, but the Aevum adapter caches one wallet client per key for its
  lifetime. Use test keys; tUSD8 and tQDAY have no value, and the client has never held real money.
- **Node for the conveniences.** `loadArtifacts`, `connectAevum` and `connectLocal` read files and load the adapters
  (Node 22+). In a browser, pass `art` and an adapter to `createClient`.
- **Aevum is a public testnet.** Reads are pinned to the newest block a receipt has proven; a read that reverts
  throws at once, a network failure is retried by the adapter and then rethrown as it is. Time cannot be moved there,
  so the deadline refund can only be shown on the local EVM.

MIT. Built by Kar for AI Native Solutions; see [`NOTICE.md`](../NOTICE.md).
