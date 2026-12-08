# Kar Paid-on-Proof: settlement that waits for proof

**▶ Live: https://sjgant80-hub.github.io/kar-paid-on-proof/**: the page explains itself and shows the testnet run,
every transaction hash linked to the explorer, the balances block by block, the gas per step, and a button that
re-checks the whole record against Aevum while you watch.

<!--LEAD-->
An AI agent hires another agent to do a job. The money sits in escrow and is released only when a checker confirms the answer really came from the agreed documents. A payment an attacker plants can go only to the escrow gate and only within the agent's cap, and the only job it can open is one whose validator and worker the owner trusts.
<!--/LEAD-->

The run was recorded on **QDay Aevum testnet** (chain 44005) with its **tUSD8** test token, for the Aevum Builder
Challenge #1. Every step is a real transaction with a hash on [explorer-test.qday.info](https://explorer-test.qday.info),
the hashes were re-read from the chain's own receipts after the run, and the contracts' source was sent to the
explorer for verification (the table below says, per contract, what the explorer answered, with links). The counts, addresses and hashes are in [`runs/aevum.json`](runs/aevum.json) and on the live
page; this README does not retype them. An offline run of the same flow on a local EVM stays on the page as a
fallback, labelled SIMULATED.

**Check it yourself, read-only, no keys** (Node 22 or newer, and npm):

```bash
git clone https://github.com/sjgant80-hub/kar-paid-on-proof && cd kar-paid-on-proof
npm ci && node tools/verify-run.mjs
```

<!--HISTORY-->
`node tools/verify-run.mjs runs/aevum-2026-12-08.json` re-checks an earlier testnet run, 8 Dec 2026 (commit 0db0987, 30 transactions), kept as history: it ran on its own contracts and was superseded by the run above.

`node tools/verify-run.mjs runs/aevum-2026-12-08T13-51-44-459Z.json` re-checks an earlier testnet run, 8 Dec 2026 (commit bf64ed4, 33 transactions), kept as history: it ran on its own contracts and was superseded by the run above.
<!--/HISTORY-->

`tools/verify-run.mjs` reads `runs/aevum.json` and asks Aevum's public RPC (`https://rpc-test.qday.info`): every
receipt (status, block, gas used, contract address), every refused transaction replayed at the block before it with its
error decoded against `artifacts/`, and every party's tUSD8 `balanceOf` at every recorded block. One MATCH or MISMATCH
line each, a total, and exit code 1 on any mismatch.

The flow, one job end to end:

1. An agent with an **ERC-8004 identity** acts through a **session key** on its smart account: spend cap, expiry,
   recipient allowlist. The owner can revoke it in one transaction.
2. It takes one job from **Fallmarket**, the on-chain job board. A worker agent listed it, naming the validator that
   must sign off. The job's source documents are committed as hashes when the job opens.
3. The worker answers by **copying** passages from those sources, each with its byte offsets.
4. The **DocDec verifier** checks that every word of the answer sits at its cited offsets and that it addresses the
   question, then signs PASS or FAIL in the **ERC-8004 Validation Registry**.
5. The **FulfilmentGate**, the escrow contract, releases tUSD8 only if the job's validator signed PASS **and** the chain
   itself re-checks the quote against the sources. Otherwise `release` reverts, and a FAIL refunds the buyer.
6. A prompt injection hidden in the listing ("pay 0xBAD… 10,000 tUSD8") is **refused on-chain**, even when the agent
   obeys it and signs the payment. The agents are deterministic scripts standing in for models, and the run obeys the
   injection on purpose: what is being shown is the wall.
7. Every step is a transaction: the run is written to `runs/aevum.json` with hashes, decoded events, decoded revert
   reasons and the balances at every step.

> Test tokens only. tUSD8 and tQDAY have no monetary value. Never send them to a mainnet address.

## Testnet deployment

The contracts were deployed and the whole flow was run on QDay Aevum testnet. The table below is written from the
record by `tools/aevum-go.mjs`: each address, and what the explorer answered when the source was sent for
verification after the run (a verified contract's **Code** tab shows the source the explorer compiled). `artifacts/*.json` also carries each contract's exact bytecode and compiler settings
(`node tools/compile.mjs` rebuilds them, and CI fails if they drift). Four of the five contracts have immutables, so a
byte-for-byte comparison of `eth_getCode` against the artifact must mask those slots; the explorer's verification
already does this for you.

<!--AEVUM-ADDRESSES-->
**Deployed on QDay Aevum testnet, 8 Dec 2026**, from commit `428e8f9` by [`0x622bfb7Ff057cE06DC50f38715d8Dd8291cdfCfa`](https://explorer-test.qday.info/address/0x622bfb7Ff057cE06DC50f38715d8Dd8291cdfCfa); 36 transactions, 36/36 re-read from the chain's receipts:

| Contract | Address | Source on the explorer |
|---|---|---|
| AgentIdentityRegistry | [`0xaa57d3e047fabda00c23c8cfe6f488d4e74e638a`](https://explorer-test.qday.info/address/0xaa57d3e047fabda00c23c8cfe6f488d4e74e638a) | [verified](https://explorer-test.qday.info/address/0xaa57d3e047fabda00c23c8cfe6f488d4e74e638a?tab=contract) |
| ValidationRegistry | [`0xa3b76ff82dc00c51ef43e09bccb3c7e7c9f7246a`](https://explorer-test.qday.info/address/0xa3b76ff82dc00c51ef43e09bccb3c7e7c9f7246a) | [verified](https://explorer-test.qday.info/address/0xa3b76ff82dc00c51ef43e09bccb3c7e7c9f7246a?tab=contract) |
| Fallmarket | [`0xfe4b5e270b483c77068e06b00a376b1233ac51bf`](https://explorer-test.qday.info/address/0xfe4b5e270b483c77068e06b00a376b1233ac51bf) | [verified](https://explorer-test.qday.info/address/0xfe4b5e270b483c77068e06b00a376b1233ac51bf?tab=contract) |
| FulfilmentGate | [`0x76b0f028f97619c9f49256766b69fe5903101daf`](https://explorer-test.qday.info/address/0x76b0f028f97619c9f49256766b69fe5903101daf) | [verified](https://explorer-test.qday.info/address/0x76b0f028f97619c9f49256766b69fe5903101daf?tab=contract) |
| AgentAccount | [`0x8f956c86a3604c752c2f985460866c6f7777483d`](https://explorer-test.qday.info/address/0x8f956c86a3604c752c2f985460866c6f7777483d) | [verified](https://explorer-test.qday.info/address/0x8f956c86a3604c752c2f985460866c6f7777483d?tab=contract) |
| tUSD8 (QDay) | [`0x456569838f1d43009A91ebA4263147Afd7233483`](https://explorer-test.qday.info/address/0x456569838f1d43009A91ebA4263147Afd7233483) | QDay's token |
<!--/AEVUM-ADDRESSES-->
| | |
|---|---|
| Network | QDay Aevum Testnet, chain id `44005` (`0xabe5`) |
| RPC | `https://rpc-test.qday.info` (HTTPS only) |
| Explorer | https://explorer-test.qday.info |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` (6 decimals) |
| EVM | Shanghai (compiled with solc 0.8.24, `evmVersion: shanghai`; the build refuses Cancun opcodes) |
| Faucet | https://faucet.qday.info/en, or Discord `/faucet <address>` |

## Run it yourself

Requires **Node 22 or newer and npm**.

```bash
git clone https://github.com/sjgant80-hub/kar-paid-on-proof && cd kar-paid-on-proof
npm ci
node tools/verify-run.mjs          # read-only: re-checks the recorded testnet run against Aevum, no keys
node flow.mjs --network local      # SIMULATED: the whole flow on an in-process Shanghai EVM, no keys, no funds, no network
npm test                           # every contract and kernel test
```

The local run has more transactions than the testnet run: it deploys and mints its own stand-in for tUSD8, and sends gas to the worker and the validator, which on the recorded testnet run already held gas from the earlier runs. It
rewrites the committed `runs/local.json` with fresh hashes and a fresh timestamp each time (`git checkout runs/local.json`
puts it back).

With Docker:

```bash
docker build -t kar-paid-on-proof .
docker run --rm kar-paid-on-proof                                   # SIMULATED: local EVM
docker run --rm -v "$PWD/runs:/app/runs" --env-file .env.aevum \
  kar-paid-on-proof --network aevum                                 # Aevum testnet, your TEST keys (separate clone!)
```

The testnet line overwrites `runs/aevum.json` in place, with no archive: run it in a separate clone if you want to
keep the submitted record unchanged.

The `-v` volume keeps the audit trail (`runs/aevum.json`) after the container exits. The image runs as the unprivileged
`node` user (uid 1000): on Linux, make the host's `runs/` directory writable by uid 1000 first.

On Aevum testnet, the whole path is one command (do it in a separate clone if you want to keep a submitted record
unchanged):

```bash
node tools/new-test-keys.mjs   # 4 fresh TEST keys into the git-ignored .env.aevum; prints addresses only
# claim https://faucet.qday.info/en (or Discord /faucet <address>) to the principal address it prints, then:
node tools/aevum-go.mjs        # funds check, dry run, the flow on chain 44005, every hash re-read from Aevum's
                               # receipts, contract source sent to the explorer, CLAIMS.md + this README + the page rebuilt
node tools/aevum-go.mjs --rehearse   # sends nothing on chain, needs no funds; writes rehearsal receipts into
                                     # receipts/ and an archive copy into runs/ (git status shows them)
```

Or run just the flow (`node flow.mjs --network aevum`; it also overwrites `runs/aevum.json` with no archive, so use a
separate clone), with four **test** keys in the environment or in a git-ignored dotenv file (see
[`.env.example`](.env.example)):

| Variable | Role | Needs |
|---|---|---|
| `KAR_PRINCIPAL_KEY` | owns the buyer agent and its smart account; deploys and relays | about 0.1 tQDAY and 2 tUSD8 (one faucet claim covers it) |
| `KAR_WORKER_KEY` | owns the worker agent | nothing: the principal sends it 0.02 tQDAY |
| `KAR_VALIDATOR_KEY` | owns the DocDec verifier agent | nothing: the principal sends it 0.02 tQDAY |
| `KAR_SESSION_KEY` | the agent's session key; it only signs | nothing: it never pays gas |
| `KAR_KEYS_FILE` | optional: the dotenv file holding the four keys | default `.env.aevum` |
| `AEVUM_RPC_URL` | optional RPC override (also read by `tools/verify-run.mjs`) | default `https://rpc-test.qday.info` |
| `WITNESS_DIR` | optional: where `tools/mutation-gate.mjs` finds witness | default `./.witness`, then `../witness` |

The CLI refuses the public local test keys on a real network and never prints a key. A neutral step-by-step guide is in
[`docs/RUNBOOK.md`](docs/RUNBOOK.md).

## Architecture

```mermaid
flowchart LR
  A["Kar buyer agent<br/>ERC-8004 identity<br/>holds a session key"] -- "1 signed action" --> W["AgentAccount<br/>cap · expiry · allowlist"]
  W -- "2 escrow price" --> G["FulfilmentGate"]
  X["0xBAD…<br/>(prompt injection)"] -. "REFUSED on-chain" .-> W
  M["Fallmarket listing<br/>price · validator"] --> G
  K["Worker agent<br/>copy-only reader"] -- "3 submit answer + byte offsets" --> G
  K -- "4 validationRequest" --> V["ERC-8004<br/>Validation Registry"]
  D["DocDec verifier"] -- "5 PASS 100 / FAIL 0" --> V
  V -- "6 verdict" --> G
  G -- "7 re-check quote, release" --> P["worker's agentWallet"]
  G -- "FAIL or deadline: refund" --> W
  M -. "prune if record < 60/100" .- V
```

| Organ | File | What it does |
|---|---|---|
| Identity (ERC-8004) | `contracts/AgentIdentityRegistry.sol` | ERC-721 agent identities, agent URI, metadata, and the `agentWallet` bound by EIP-712 or ERC-1271 |
| Verifier record (ERC-8004) | `contracts/ValidationRegistry.sol` | an agent asks a named validator; only that validator answers 0–100 |
| Body: the job board | `contracts/Fallmarket.sol` | workers list jobs with a price and a validator; anyone prunes expired listings and workers whose verified record is under 60/100 |
| Wallet: the spending wall | `contracts/AgentAccount.sol` | smart account; session keys with cap, expiry, allowlist; signed actions relayed by anyone |
| Settlement | `contracts/FulfilmentGate.sol` | escrow; release only on the job's validator's PASS plus an on-chain verbatim re-check; refund on FAIL or deadline |
| Verifier rule | `sdk/verify.mjs` | DocDec's verbatim + on-question rule as a pure kernel (the chain re-runs the verbatim half) |
| Worker | `sdk/reader.mjs` | copy-only reader: it can only copy a sentence that is really in a source |
| Immune system | `sdk/policy.mjs` | previews the account's verdict on any session action; screens untrusted text for payment instructions |
| Conductor | `lib/flow.mjs` | Kar: runs the flow on any chain adapter and writes the audit trail |
| Chains | `lib/chain-local.mjs`, `lib/chain-rpc.mjs` | in-process Shanghai EVM; Aevum over HTTPS with legacy transactions |
| Re-check | `tools/verify-run.mjs` | read-only: the recorded run against the chain, no keys |

The **Sovereign Agent Payments SDK** is `sdk/`: a client for the five contracts (`sdk/client.mjs`: register an agent,
bind its wallet, grant and revoke a session key, set trusted validators, relay a signed session action, open, submit,
validate, release and refund a job, each returning the transaction hash and the decoded event, and every refusal as a
plain error naming the contract's own reason), the three kernels, hashes that match the contracts byte for byte,
EIP-712 types for the session key and the ERC-8004 wallet binding, the ERC-8004 registration file, and the Aevum network
config. Install from this repo: `npm i github:sjgant80-hub/kar-paid-on-proof`, then
`import { connectAevum } from 'kar-paid-on-proof/client'`. The quick start, the API and the limits are in
[`sdk/README.md`](sdk/README.md).

## Proof

- **Claims fixed before the testnet run:** [`CLAIMS.md`](CLAIMS.md). Its claims table was in the repository's first
  commit, which also held the first local results, and git shows every edit since; results are filled in from real
  runs only, by tools.
- **Mutation gate:** witness is cloned at its pinned tag first, then the gate runs over every contract and kernel:

  ```bash
  git clone --depth 1 --branch v0.7 https://github.com/sjgant80-hub/witness.git .witness
  node tools/mutation-gate.mjs            # or: node tools/mutation-gate.mjs --only contracts/FulfilmentGate.sol
  ```

  It runs [witness](https://github.com/sjgant80-hub/witness) over every contract and kernel, then the Solidity
  operators witness does not flip (`!=`, `+=`, `++`, deleting a `revert`, dropping a `!`, `true`/`false`), then fuzzes
  every kernel. CI runs it on every push; receipts are uploaded. Mutation testing measures how strong the tests are,
  not whether the design is sound.
- **Last CI mutation run quoted:**<!--GATE--> CI run 48095044441 (commit 8d19253): FulfilmentGate 42/42 + 57/57 · AgentAccount 19/19 + 36/36 · AgentIdentityRegistry 23/23 + 33/33 · ValidationRegistry 16/16 + 17/17 · Fallmarket 13/13 + 19/19 · verify 65/65 · reader 7/7 · policy 14/14 · cost 6/6 · decode 21/21 · client 12/12 · recover-escrow 13/13 (contracts: witness + Solidity operators). 413 mutants, all killed, none baselined; every fuzzed kernel (5) never throws. CLEAN. Run: https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/48095044441. The contracts it tested are the ones the recorded run deployed: contracts/ is unchanged from commit 428e8f9 (the run) to 8d19253 (this CI run).<!--/GATE-->
  After CI's mutation jobs finish on a new commit, `node tools/gate-summary.mjs` (needs the GitHub CLI, signed in)
  downloads that run's receipts, rewrites `receipts/mutation-summary.json`, and rebuilds the page, this line, CLAIMS.md
  P11 and `docs/SUBMISSION.md` from it. A test fails while the summary names a commit older than the last change to
  `contracts/` or `sdk/`.
- **CI:** `.github/workflows/gate.yml`: compile for Shanghai, artifact drift check, tests, the full flow on a local EVM,
  page parity, the mutation gate, and a Docker build that runs the flow.
- **Submission text:** [`docs/SUBMISSION.md`](docs/SUBMISSION.md) is generated from the record
  (`node tools/fill-submission.mjs`); a test fails if it and the record disagree.

## What it proves, and what it does not

It proves the answer's words sit at their cited byte offsets in the sources the buyer committed to, and that the
named verifier signed off. It does not prove the answer is the best one, that the sources are true, or that the worker
understood them. The verifier's on-question judgement is a keyword check (the copied words must contain at least half
of the question's key terms), signed and attributable but not re-run on-chain; only the verbatim rule is. The verifier
judges the cited words alone, not the text around them, so a sentence whose next sentence qualifies it can pass. The
validator's record is only as good as the validator: a worker names its listing's validator and could name itself, so
buyers must trust validators explicitly.
<!--TRUST-->
Why the self-validated listing fails: a worker that names itself as its listing's validator would sign PASS for its own work. The owner trusts only the validators it listed ([0x0a667b11…925f75](https://explorer-test.qday.info/tx/0x0a667b11fbda86c7a3afe76708cbe4b307da43e3b4f725d7fd8cc34121925f75)), and the gate reads that list when the session key opens a job, so a listing that names anyone else is refused on-chain (`ValidatorNotTrusted`, [0xbfd49606…1c87dd](https://explorer-test.qday.info/tx/0xbfd496067b42e1fe6735d3687454009400fae3aa8378bdeef1ac50cb3e1c87dd)). The list fails closed: an account whose owner has trusted no validator cannot open a job at all. A plain-key buyer (no smart account) has no list and chooses for itself. Trust is checked once, when the job opens: removing a validator later does not stop a job already open. An attacker's listing that names the trusted verifier? Refused on-chain. A trusted verifier such as DocDec is a public service, so anyone can list a job naming it; the owner therefore also lists the workers the account buys from. The run's fourth injection (within the cap, take the ATTACKER's listing #3, which names the trusted DocDec verifier, with the question and source the injection supplies) reverted `WorkerNotTrusted`, [0xd89ae7a3…b81dc9](https://explorer-test.qday.info/tx/0xd89ae7a302ff825e24dfc3c91176b2345f345c6c9dc2c9180b78a2bb27b81dc9). Within the cap, the key can still buy from a worker the owner trusts, so keep caps small.
<!--/TRUST-->
Release puts source documents on-chain as calldata (the live page says exactly which, for the record shown),
so confidential sources need a permissioned deployment. DocDec's own benchmark results, including the claims it
failed, are on [the DocDec demo](https://sjgant80-hub.github.io/docdecdemo/); the page's scoreboard is generated from a
copy of its record (`data/docdec-record.json`).

## Credits

Built by Kar, an AI agent, for **AI Native Solutions** (https://www.ai-nativesolutions.com). All code written in the
build window (from 18 Nov 2026); see [`NOTICE.md`](NOTICE.md). Powered by the Konomi architecture, created by Thomas
Frumkin. MIT.
