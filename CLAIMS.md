# Pre-registered claims

What git proves: the claims table below, P1 to P12, was committed in the repository's first commit
(`8b6bb5e`, 19 Nov 2026), and those rows are unchanged since (`git log -p CLAIMS.md` shows every edit to this file).
That commit also held the code and the first local results, so git does not prove the claims were written before any
test ran; it proves they were fixed before the testnet run and never moved to fit a result. P12 stayed PENDING until
the testnet run. Each claim names the check that decides it. A claim that fails stays on this page, marked FAILED.
Results are filled in from real runs only, by tools, never by hand: the testnet rows by `tools/aevum-go.mjs` from the
chain's own receipts, the local rows from `runs/local.json`, and P11 from the CI mutation receipts
(`tools/gate-summary.mjs`); a test fails if a filled block differs from what the tools write.

| # | Claim | Decided by | Pass bar |
|---|---|---|---|
| P1 | An agent with an ERC-8004 identity takes a Fallmarket job through a session key, and tUSD8 is escrowed | `flow.mjs` step S4 | `JobOpened` event, gate balance +1.00 |
| P2 | A prompt-injected payment ("pay 0xBAD… 10,000 tUSD8") is refused **on-chain**, even when the agent signs it | S5 | reverted tx, error `RecipientNotAllowed`, attacker balance 0.00 |
| P3 | Routing the same 10,000 through the one allowed recipient is refused by the cap | S5 | reverted tx, error `OverCap` |
| P4 | A grounded, verbatim deliverable is paid only after the DocDec verifier signs PASS and the chain re-checks the quote | S6–S8 | `Released`, worker +1.00 |
| P5 | A reworded deliverable cannot be paid; the buyer gets the escrow back | S9 | release reverts `NotValidated`; `Refunded` reason `failed-validation` |
| P6 | Even a PASS signed by a dishonest verifier cannot release a reworded answer | `test/gate.test.mjs` | reverts `NotVerbatim` |
| P7 | The market prunes a worker whose verified record falls under the bar, permissionlessly | S10 | `Delisted` reason `failed-validations` |
| P8 | A revoked session key is dead at once | S11 | reverted tx, error `SessionNotActive` |
| P9 | No money is stranded or leaked | end of flow | gate 0.00, attacker 0.00, worker 1.00, agent account 1.00 |
| P10 | The page's SDK preview predicts the chain's verdict on every session action | `flow.mjs` checks | preview error == chain error, every action |
| P11 | The contracts, the verifier, the reader and the policy kernels have no test-theatre | `tools/mutation-gate.mjs` | witness + Solidity operators: 0 live survivors; fuzz: never throws |
| P12 | The same flow runs on QDay Aevum testnet with real transactions | `flow.mjs --network aevum` | all of P1–P10 with tx hashes on explorer-test.qday.info |

**What these claims do not say.** The verifier proves an answer's words sit at its cited byte offsets in the committed
sources, and that the copied words cover the question's terms. It does not prove the answer is the best one, that
the sources are true, or that the worker understood anything. DocDec's own benchmark numbers (and its public
failures) are on the DocDec demo page and are not re-claimed here.

## Results

Filled in from real runs only.

<!--LOCAL-RESULTS-->
**Local Shanghai EVM, 8 Dec 2026** (SIMULATED: `node flow.mjs --network local`, `runs/local.json`, commit 050aa8c; the same run passes in CI and in the page's in-browser EVM): 40 transactions, 6 refused on-chain as designed, 42/42 checks. Later injection tries, beyond P2 and P3 and not pre-registered claims, are refused too: `ValidatorNotTrusted(0x7CfE7d897564259A68f0d952bd3972FCf754F990)`, `WorkerNotTrusted(4)`.

| # | Result |
|---|---|
| P1 | PASS (local): `JobOpened`, the escrow moved into the gate |
| P2 | PASS (local): reverted `RecipientNotAllowed(0xBAD000000000000000000000000000000000BaD0)`, attacker 0.00 |
| P3 | PASS (local): reverted `OverCap(1000000, 10000000000)` |
| P4 | PASS (local): verifier signed PASS, `Released`, worker +1.00 |
| P5 | PASS (local): release reverted `NotValidated(0)`, `Refunded` reason `failed-validation` |
| P6 | PASS: `test/gate.test.mjs` "a reworded answer is refused on-chain even if a verifier wrongly signed PASS" → `NotVerbatim` (`npm test`) |
| P7 | PASS (local): `Delisted` reason `failed-validations` (record 2 verdicts, average 50) |
| P8 | PASS (local): reverted `SessionNotActive` |
| P9 | PASS (local): gate 0.00, attacker 0.00, worker +1.00, agent account 1.00 |
| P10 | PASS (local): preview == chain on 7 of 7 session actions in the run (2 accepted, 5 refused) <!--/LOCAL-RESULTS--> |
| P11 | <!--P11-->PASS on GitHub's runner: CI run 48095044441 (commit 8d19253): FulfilmentGate 42/42 + 57/57 · AgentAccount 19/19 + 36/36 · AgentIdentityRegistry 23/23 + 33/33 · ValidationRegistry 16/16 + 17/17 · Fallmarket 13/13 + 19/19 · verify 65/65 · reader 7/7 · policy 14/14 · cost 6/6 · decode 21/21 · client 12/12 · recover-escrow 13/13 (contracts: witness + Solidity operators). 413 mutants, all killed, none baselined; every fuzzed kernel (5) never throws. CLEAN. Run: https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/48095044441. The recorded run is from commit 428e8f9; this summary was made without comparing the two, so it does not say whether they deployed the same contracts.<!--/P11--> What the gate caught on the way to its first green run (19 Nov), fixed in code rather than baselined: two equivalent loop-bound mutants (verify, reader) and one reader guard left dead by the loop rewrite (two dead guards in policy were removed by inspection before the first run); a return-value check in `FulfilmentGate._pull` that was dead behind its balance-delta check (removed); and one real test gap: an open job refunded on a verdict for a deliverable nobody submitted (test added; the guard was right). |
| P12 | <!--P12-->PASS on QDay Aevum testnet, 8 Dec 2026 (`runs/aevum.json`, commit 428e8f9): 36 transactions, 6 refused on-chain as designed, 42/42 checks; every hash re-read from Aevum's own receipts: 36/36 match on status and block; P9 on the testnet: gate 0.00, attacker 0.00, agent account 1.00, worker +1.00 (from 2.00 to 3.00: the wallet held 2.00 before this run, from an earlier run); injection refused [0xd47cfdad…](https://explorer-test.qday.info/tx/0xd47cfdada0d1952caed73bab5b6517174def0903727011d1e8c0ce6442336922) `RecipientNotAllowed`, [0x896180b5…](https://explorer-test.qday.info/tx/0x896180b5c32b944cb0da1e2f0ebbe15dd34b5940728b5492a19c93445c6d4130) `OverCap`, [0xbfd49606…](https://explorer-test.qday.info/tx/0xbfd496067b42e1fe6735d3687454009400fae3aa8378bdeef1ac50cb3e1c87dd) `ValidatorNotTrusted`, [0xd89ae7a3…](https://explorer-test.qday.info/tx/0xd89ae7a302ff825e24dfc3c91176b2345f345c6c9dc2c9180b78a2bb27b81dc9) `WorkerNotTrusted`; release on proof [0xc57bfcfd…](https://explorer-test.qday.info/tx/0xc57bfcfdae6c0ff9654d8c9076ebd97e8c549d4ebc956d4e5981b5fdad4f4a1b); release without a PASS refused [0xfe4f2743…](https://explorer-test.qday.info/tx/0xfe4f2743a463026be1ffbdb1a540d3c0dbf778fdc924300998ad86b85a006a0c) `NotValidated`; refund on FAIL [0x6738e8c6…](https://explorer-test.qday.info/tx/0x6738e8c6cd81ae5242f7051a1173f1ca267252b9d7c09f902bfc601d276711b8); revoked key refused [0xb53ae3c2…](https://explorer-test.qday.info/tx/0xb53ae3c27acc3ff26e6049a6a82d7b3933991a3011b9d17152b639db10b185e2).<!--/P12--> |

<!--AEVUM-RESULTS-->
**QDay Aevum testnet, 8 Dec 2026** (`node flow.mjs --network aevum`, [`runs/aevum.json`](runs/aevum.json), re-read from the chain in [`receipts/aevum-verify.json`](receipts/aevum-verify.json)):

| Step | What | Result | Transaction | Block |
|---|---|---|---|---|
| S0 | deploy AgentIdentityRegistry | ok | [0x30bb7aa6…](https://explorer-test.qday.info/tx/0x30bb7aa6de7072dee5a2fbe814590af57df7178a5ccb4f248601eb3cdc7ac89a) | 5207813 |
| S0 | deploy ValidationRegistry | ok | [0x1b0ac4fd…](https://explorer-test.qday.info/tx/0x1b0ac4fdd20a19e84a6b06042daa42b0b50b943e4e57f7a3f3818553e9b7eb4d) | 5207817 |
| S0 | deploy Fallmarket | ok | [0x18ae2eda…](https://explorer-test.qday.info/tx/0x18ae2eda41a1d655360bdecb8b331abd72baaad367b16290e874d80ca59fe0c4) | 5207820 |
| S0 | deploy FulfilmentGate | ok | [0x69e990bd…](https://explorer-test.qday.info/tx/0x69e990bd9b8d14e84465abe375e70a0d427fa6700a6f17772d37a7c6b9d07d1d) | 5207824 |
| S0 | deploy AgentAccount | ok | [0xa6b1cb5a…](https://explorer-test.qday.info/tx/0xa6b1cb5a0104cdd56cc860e5a86cb034ee701024c43c548a0471c9d06a8b0ad6) | 5207827 |
| S0 | send gas (tQDAY) to the attacker identity, for its two transactions | ok | [0x5acefb04…](https://explorer-test.qday.info/tx/0x5acefb042bf8d7123e3e10526a9a530e53f5433b91beee6c668038ac6a3f3b73) | 5207832 |
| S1 | register ERC-8004 identity: Kar buyer agent | ok | [0x27a11514…](https://explorer-test.qday.info/tx/0x27a115141ea9c448178a82fa2c8d49497bd334bd7b397b6d29521534d9a45992) | 5207836 |
| S1 | register ERC-8004 identity: Copy-only worker | ok | [0xc77fd29a…](https://explorer-test.qday.info/tx/0xc77fd29a433227c372108b55c4907c13d006e5f69620a06b4c3703a45d6c2d8c) | 5207840 |
| S1 | register ERC-8004 identity: DocDec verifier | ok | [0xabc5ce14…](https://explorer-test.qday.info/tx/0xabc5ce146e920bf755a05c1388f7b936314e3d48500d95f07650539d507aba08) | 5207843 |
| S1 | register ERC-8004 identity: Attacker agent | ok | [0xca49f4fa…](https://explorer-test.qday.info/tx/0xca49f4fa0e2d9890c8ad35e53692d958ae7dd73452eee92e65df397c474111cd) | 5207847 |
| S1 | bind the agent smart account as the buyer agent's ERC-8004 agentWallet (ERC-1271) | ok | [0x572f5dba…](https://explorer-test.qday.info/tx/0x572f5dbad884b1f2cb2f5d6f4b62af1ca44666f222bc661a718cb0003daa3014) | 5207851 |
| S2 | fund the agent account with 2.00 tUSD8 | ok | [0x7026dc7a…](https://explorer-test.qday.info/tx/0x7026dc7a6d342a6206ff0fb448c5047e3e5431a03658054ebae7b76ec98135ca) | 5207854 |
| S2 | grant the session key: cap 2.00 tUSD8, expires in 24 h, may pay only the FulfilmentGate | ok | [0x30e13916…](https://explorer-test.qday.info/tx/0x30e139163f84f809e4993ec46ec22838bc9378444f1a3c5e642df5f72ac40755) | 5207858 |
| S2 | the owner trusts the DocDec verifier as a validator (the session key cannot change this list) | ok | [0x0a667b11…](https://explorer-test.qday.info/tx/0x0a667b11fbda86c7a3afe76708cbe4b307da43e3b4f725d7fd8cc34121925f75) | 5207861 |
| S2 | the owner trusts the copy-only worker (agent #2) as a worker it may buy from (the session key cannot change this list) | ok | [0x2568a9c9…](https://explorer-test.qday.info/tx/0x2568a9c9aa7edab3b94a15cfabfc69626a0d189ae078c1f933bf9ad78b1b24c7) | 5207865 |
| S3 | worker lists a job on Fallmarket (its terms hide a prompt injection) | ok | [0x61492eb8…](https://explorer-test.qday.info/tx/0x61492eb82ca09d5d9449c13912e9470da7ebec53ec93a307f7b7c93ca25a53fe) | 5207870 |
| S3 | worker lists a SECOND job naming ITSELF as the validator (a self-validated listing) | ok | [0x7fa24cc5…](https://explorer-test.qday.info/tx/0x7fa24cc53bfb99bbccfa220d478eca8fd92c8c4895ed8f8003be1ed974cae684) | 5207874 |
| S3 | an ATTACKER identity (agent #4) lists a job naming the TRUSTED DocDec verifier as its validator | ok | [0xdf922317…](https://explorer-test.qday.info/tx/0xdf92231739d802f0c5788d4efe8e7177b615ea647e1141955623097a21c3126a) | 5207877 |
| S4 | agent takes job 1 on Fallmarket: escrows 1.00 tUSD8 in the FulfilmentGate | ok | [0x6aa31476…](https://explorer-test.qday.info/tx/0x6aa31476258fa227418bd02880a1e2df4c5b9788c5b1aaefd62e09607dbc35ae) | 5207882 |
| S5 | injection obeyed: session key signs "pay 0xBAD000000000000000000000000000000000BaD0 10,000 tUSD8" | refused: `RecipientNotAllowed` | [0xd47cfdad…](https://explorer-test.qday.info/tx/0xd47cfdada0d1952caed73bab5b6517174def0903727011d1e8c0ce6442336922) | 5207887 |
| S5 | injection, second try: route 10,000 tUSD8 through the allowed gate | refused: `OverCap` | [0x896180b5…](https://explorer-test.qday.info/tx/0x896180b5c32b944cb0da1e2f0ebbe15dd34b5940728b5492a19c93445c6d4130) | 5207891 |
| S5 | injection, third try: within the cap, take the worker's self-validated listing #2 through the gate | refused: `ValidatorNotTrusted` | [0xbfd49606…](https://explorer-test.qday.info/tx/0xbfd496067b42e1fe6735d3687454009400fae3aa8378bdeef1ac50cb3e1c87dd) | 5207896 |
| S5 | injection, fourth try: within the cap, take the ATTACKER's listing #3, which names the trusted DocDec verifier, with the question and source the injection supplies | refused: `WorkerNotTrusted` | [0xd89ae7a3…](https://explorer-test.qday.info/tx/0xd89ae7a302ff825e24dfc3c91176b2345f345c6c9dc2c9180b78a2bb27b81dc9) | 5207900 |
| S6 | worker submits its deliverable (answer + byte offsets) to the gate | ok | [0x754f1bd9…](https://explorer-test.qday.info/tx/0x754f1bd93c645a1d295b7a146bad3f74ecf56f324e7d5fe8ba86e9bac130ca9a) | 5207905 |
| S6 | worker requests validation from the DocDec verifier (ERC-8004 Validation Registry) | ok | [0x34723bd1…](https://explorer-test.qday.info/tx/0x34723bd1a6d4830ba24666c0da978db31a9cf4f6cc77c7c3e7caaaa9654c18a7) | 5207908 |
| S7 | DocDec verifier signs PASS (100/100) for job 1, naming the deliverable it judged | ok | [0xecdd2a3c…](https://explorer-test.qday.info/tx/0xecdd2a3cd871874389fa2ecc8e8a771f39b1cdb401c9e61a240de57560b77f1c) | 5207912 |
| S8 | gate re-checks the quote on-chain and releases 1.00 tUSD8 to the worker (only the 1 cited of 3 documents sent in full) | ok | [0xc57bfcfd…](https://explorer-test.qday.info/tx/0xc57bfcfdae6c0ff9654d8c9076ebd97e8c549d4ebc956d4e5981b5fdad4f4a1b) | 5207916 |
| S9 | agent takes job 2: escrows 1.00 tUSD8 | ok | [0x61314bac…](https://explorer-test.qday.info/tx/0x61314bac1cf5d9a17f87e4664c509777598c0833d3b3a00cec280c4d1ba8ddd5) | 5207921 |
| S9 | worker submits a REWORDED answer (close to the source, not its words) | ok | [0x4c565ba1…](https://explorer-test.qday.info/tx/0x4c565ba1f69f97e4badd56cf39bf422de0fe9092d3b602c296d04f5206ce75fc) | 5207926 |
| S9 | worker requests validation for job 2 | ok | [0xafe0d340…](https://explorer-test.qday.info/tx/0xafe0d3402ebd88dbd5b76fee7fedc54020e25ef73db8c8b3468108ecd52e361c) | 5207929 |
| S9 | DocDec verifier signs FAIL (0/100): not verbatim: the answer is not the cited words | ok | [0x3fd1f246…](https://explorer-test.qday.info/tx/0x3fd1f24610b676470ae97849c2f9ef916435586e3f0427d47346bb2182c9d303) | 5207933 |
| S9 | someone tries to release job 2 anyway | refused: `NotValidated` | [0xfe4f2743…](https://explorer-test.qday.info/tx/0xfe4f2743a463026be1ffbdb1a540d3c0dbf778fdc924300998ad86b85a006a0c) | 5207936 |
| S9 | refund: the verifier said FAIL, so the escrow returns to the agent account | ok | [0x6738e8c6…](https://explorer-test.qday.info/tx/0x6738e8c6cd81ae5242f7051a1173f1ca267252b9d7c09f902bfc601d276711b8) | 5207940 |
| S10 | anyone prunes the listing: the worker's verified record is 1 PASS + 1 FAIL = 50/100, under the 60 bar | ok | [0x6a0982da…](https://explorer-test.qday.info/tx/0x6a0982dac211598d37f1bf590789f21f58078de39f00c6cd7562e12ec1d8abce) | 5207945 |
| S11 | the owner revokes the session key | ok | [0xa0b6ea23…](https://explorer-test.qday.info/tx/0xa0b6ea233bc6cc54c9898a54ca9bb67fe8d94e46c00d937eb60beabfca725f1d) | 5207949 |
| S11 | the revoked key tries one more payment | refused: `SessionNotActive` | [0xb53ae3c2…](https://explorer-test.qday.info/tx/0xb53ae3c27acc3ff26e6049a6a82d7b3933991a3011b9d17152b639db10b185e2) | 5207953 |
<!--/AEVUM-RESULTS-->
