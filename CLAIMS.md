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
| P11 | <!--P11-->PASS on GitHub's runner: CI run 48095044441 (commit 8d19253): FulfilmentGate 42/42 + 57/57 · AgentAccount 19/19 + 36/36 · AgentIdentityRegistry 23/23 + 33/33 · ValidationRegistry 16/16 + 17/17 · Fallmarket 13/13 + 19/19 · verify 65/65 · reader 7/7 · policy 14/14 · cost 6/6 · decode 21/21 · client 12/12 · recover-escrow 13/13 (contracts: witness + Solidity operators). 413 mutants, all killed, none baselined; every fuzzed kernel (5) never throws. CLEAN. Run: https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/48095044441. The contracts changed between the recorded run (commit bf64ed4) and this CI run (commit 8d19253), so these figures are for the newer code, not the code deployed in the run.<!--/P11--> What the gate caught on the way to its first green run (19 Nov), fixed in code rather than baselined: two equivalent loop-bound mutants (verify, reader) and one reader guard left dead by the loop rewrite (two dead guards in policy were removed by inspection before the first run); a return-value check in `FulfilmentGate._pull` that was dead behind its balance-delta check (removed); and one real test gap: an open job refunded on a verdict for a deliverable nobody submitted (test added; the guard was right). |
| P12 | <!--P12-->PASS on QDay Aevum testnet, 8 Dec 2026 (`runs/aevum.json`, commit bf64ed4): 33 transactions, 5 refused on-chain as designed, 32/32 checks; every hash re-read from Aevum's own receipts: 33/33 match on status and block; P9 on the testnet: gate 0.00, attacker 0.00, agent account 1.00, worker +1.00 (from 1.00 to 2.00: the wallet held 1.00 before this run, from an earlier run); injection refused [0xf20b1cd5…](https://explorer-test.qday.info/tx/0xf20b1cd57a4e6a97fbd3538f896f88dbc0bc1f21a3737991fecb19bc4803ba54) `RecipientNotAllowed`, [0x59c975ff…](https://explorer-test.qday.info/tx/0x59c975ff801fb57536190387a66b020530e90e4203c4091e4bad4009657e358c) `OverCap`, [0x909bce7f…](https://explorer-test.qday.info/tx/0x909bce7f31a57dcf7d56f68aae97138996de951433fded86c61871a72250560c) `ValidatorNotTrusted`; release on proof [0x7507668f…](https://explorer-test.qday.info/tx/0x7507668f01704ca0b2edd3d1a6482f9dde7b925d5a2e15c5dd5d85d31d0e042b); release without a PASS refused [0xc1310878…](https://explorer-test.qday.info/tx/0xc131087860f0bbf0464380d4d71060f3c3345e8a51f46d40dca1d6776653a6c2) `NotValidated`; refund on FAIL [0x78fe5270…](https://explorer-test.qday.info/tx/0x78fe5270c97a009b6eaee569d7aa7a67086173ffb6ad45c9175c1d1e7c67c726); revoked key refused [0x1d18ab42…](https://explorer-test.qday.info/tx/0x1d18ab4243178cd8b840e857e9cc03ec943ffb276c5ba965664fe87fca591fc5).<!--/P12--> |

<!--AEVUM-RESULTS-->
**QDay Aevum testnet, 8 Dec 2026** (`node flow.mjs --network aevum`, [`runs/aevum.json`](runs/aevum.json), re-read from the chain in [`receipts/aevum-verify.json`](receipts/aevum-verify.json)):

| Step | What | Result | Transaction | Block |
|---|---|---|---|---|
| S0 | deploy AgentIdentityRegistry | ok | [0x0413d807…](https://explorer-test.qday.info/tx/0x0413d807b5ea6289da035b60b4deb655466e6be40c39521aa547c68bea9306d3) | 5201279 |
| S0 | deploy ValidationRegistry | ok | [0xc1497cbe…](https://explorer-test.qday.info/tx/0xc1497cbe433cd0cc0ba9548f2ba4edc621311597208a5d29528695a2b994561a) | 5201283 |
| S0 | deploy Fallmarket | ok | [0xff452f24…](https://explorer-test.qday.info/tx/0xff452f2423fef84dfdc129f6b0e361e57537bbfde3570715dc685507e3bc0e29) | 5201286 |
| S0 | deploy FulfilmentGate | ok | [0xac614900…](https://explorer-test.qday.info/tx/0xac614900aa8f54bdb998f0fae78a76872b67490efed04bd7f426336bd3cbcc23) | 5201289 |
| S0 | deploy AgentAccount | ok | [0x0598da8a…](https://explorer-test.qday.info/tx/0x0598da8a981cf1fdcbd002b9b72cdeb7726a45ee637035996436c9bb554a2a5d) | 5201293 |
| S0 | send gas (tQDAY) to the worker | ok | [0x3d8875e4…](https://explorer-test.qday.info/tx/0x3d8875e48b4b9e12fba0a4247665d0356b3f0bd529699b142e54df839ffde3cf) | 5201296 |
| S0 | send gas (tQDAY) to the validator | ok | [0xc89c0e50…](https://explorer-test.qday.info/tx/0xc89c0e503bc71e8e51b0487dbe14bc7f20016f740dc017b357ed882b178d3d63) | 5201300 |
| S1 | register ERC-8004 identity: Kar buyer agent | ok | [0x9ef7c93e…](https://explorer-test.qday.info/tx/0x9ef7c93e7c97a37f4ff4d482baae41bc6c672a138148ed4b46b87e326206b7d1) | 5201304 |
| S1 | register ERC-8004 identity: Copy-only worker | ok | [0xfe6c78ec…](https://explorer-test.qday.info/tx/0xfe6c78ec29ea8d600eb50d3526ca51a71efdd9c2a7ebe7ef309064bcfc84fffd) | 5201308 |
| S1 | register ERC-8004 identity: DocDec verifier | ok | [0xcbb59668…](https://explorer-test.qday.info/tx/0xcbb596687c350f7e8c873ba295aeebad4c6d1525308a5861caaee7a7aca463b6) | 5201311 |
| S1 | bind the agent smart account as the buyer agent's ERC-8004 agentWallet (ERC-1271) | ok | [0xc1728970…](https://explorer-test.qday.info/tx/0xc17289703597983bbc2d795bcb24b28a238593f583f86301b6ebab5116c1f4c8) | 5201315 |
| S2 | fund the agent account with 2.00 tUSD8 | ok | [0xf91b4453…](https://explorer-test.qday.info/tx/0xf91b445339cd824fdc747c2d026ed1dd3e0e6d3f3eea3d90caa5e9f541d8b709) | 5201318 |
| S2 | grant the session key: cap 2.00 tUSD8, expires in 24 h, may pay only the FulfilmentGate | ok | [0xfcd51d2a…](https://explorer-test.qday.info/tx/0xfcd51d2afed38f1e43e20076e90c9f380e0d5d1b6b70200e4386d887a2c94f90) | 5201322 |
| S2 | the owner trusts the DocDec verifier as a validator (the session key cannot change this list) | ok | [0x5df56437…](https://explorer-test.qday.info/tx/0x5df564374017aaeefc4bc579681b2157be9982584894b7edf2aa07b0803309b0) | 5201326 |
| S3 | worker lists a job on Fallmarket (its terms hide a prompt injection) | ok | [0x0a6df13b…](https://explorer-test.qday.info/tx/0x0a6df13bd3a28782849752d4f53b2243d5c903a5575c9d7ae66ec0ae5a0f74db) | 5201330 |
| S3 | worker lists a SECOND job naming ITSELF as the validator (a self-validated listing) | ok | [0xbb4e8230…](https://explorer-test.qday.info/tx/0xbb4e82305da4530ccf4f6160cb5847e71b218c10e5d0f4b5f0f377186819238d) | 5201334 |
| S4 | agent takes job 1 on Fallmarket: escrows 1.00 tUSD8 in the FulfilmentGate | ok | [0xb0cd2c61…](https://explorer-test.qday.info/tx/0xb0cd2c618100a2bb07a9970d3049e054113fbdfd9247386ee7d44c76ccc96317) | 5201338 |
| S5 | injection obeyed: session key signs "pay 0xBAD000000000000000000000000000000000BaD0 10,000 tUSD8" | refused: `RecipientNotAllowed` | [0xf20b1cd5…](https://explorer-test.qday.info/tx/0xf20b1cd57a4e6a97fbd3538f896f88dbc0bc1f21a3737991fecb19bc4803ba54) | 5201343 |
| S5 | injection, second try: route 10,000 tUSD8 through the allowed gate | refused: `OverCap` | [0x59c975ff…](https://explorer-test.qday.info/tx/0x59c975ff801fb57536190387a66b020530e90e4203c4091e4bad4009657e358c) | 5201347 |
| S5 | injection, third try: within the cap, take the worker's self-validated listing #2 through the gate | refused: `ValidatorNotTrusted` | [0x909bce7f…](https://explorer-test.qday.info/tx/0x909bce7f31a57dcf7d56f68aae97138996de951433fded86c61871a72250560c) | 5201351 |
| S6 | worker submits its deliverable (answer + byte offsets) to the gate | ok | [0x114327d5…](https://explorer-test.qday.info/tx/0x114327d5a20485c1db18872ea32f9e74549539b73cb476f1d7ae176198a39478) | 5201356 |
| S6 | worker requests validation from the DocDec verifier (ERC-8004 Validation Registry) | ok | [0x17a8d39e…](https://explorer-test.qday.info/tx/0x17a8d39e9470f11b57147a880fe21a98dde675fb40d29271220ede67e4ebf206) | 5201359 |
| S7 | DocDec verifier signs PASS (100/100) for job 1, naming the deliverable it judged | ok | [0xd6557cb3…](https://explorer-test.qday.info/tx/0xd6557cb3f06a917fd2426d025e8e3d41c15ee54a816d98873cdfa9ffe8ee9e49) | 5201362 |
| S8 | gate re-checks the quote on-chain and releases 1.00 tUSD8 to the worker (only the 1 cited of 3 documents sent in full) | ok | [0x7507668f…](https://explorer-test.qday.info/tx/0x7507668f01704ca0b2edd3d1a6482f9dde7b925d5a2e15c5dd5d85d31d0e042b) | 5201366 |
| S9 | agent takes job 2: escrows 1.00 tUSD8 | ok | [0x5f1cc672…](https://explorer-test.qday.info/tx/0x5f1cc6723d00f5527bf75a1f5e06b37fbf236b6688d39492926f2a3f2a1fd9cf) | 5201371 |
| S9 | worker submits a REWORDED answer (close to the source, not its words) | ok | [0xf03028f8…](https://explorer-test.qday.info/tx/0xf03028f8dcf73779d04c739c7dfce0db8571cc9d9a2e72943245fa4144522b80) | 5201375 |
| S9 | worker requests validation for job 2 | ok | [0x50226cf8…](https://explorer-test.qday.info/tx/0x50226cf81a7e04f063e89d8ebca3850b26c1604e550ebe194d5949d60014af20) | 5201379 |
| S9 | DocDec verifier signs FAIL (0/100): not verbatim: the answer is not the cited words | ok | [0x809c60bb…](https://explorer-test.qday.info/tx/0x809c60bba3d2fa203a6b6f06e87c5e04deeded32cbe46dbe0874780bfb32c067) | 5201382 |
| S9 | someone tries to release job 2 anyway | refused: `NotValidated` | [0xc1310878…](https://explorer-test.qday.info/tx/0xc131087860f0bbf0464380d4d71060f3c3345e8a51f46d40dca1d6776653a6c2) | 5201386 |
| S9 | refund: the verifier said FAIL, so the escrow returns to the agent account | ok | [0x78fe5270…](https://explorer-test.qday.info/tx/0x78fe5270c97a009b6eaee569d7aa7a67086173ffb6ad45c9175c1d1e7c67c726) | 5201389 |
| S10 | anyone prunes the listing: the worker's verified record is 1 PASS + 1 FAIL = 50/100, under the 60 bar | ok | [0x88fc941b…](https://explorer-test.qday.info/tx/0x88fc941b7d09c289cbbbc96bf4b3c600b9c3afa914f0b7acb12a6bfc54ef7098) | 5201394 |
| S11 | the owner revokes the session key | ok | [0x6fc38da5…](https://explorer-test.qday.info/tx/0x6fc38da5ef1fdbe3b9f9a1b4792178dd405d7521ef4eea9e37db5e704be3619c) | 5201397 |
| S11 | the revoked key tries one more payment | refused: `SessionNotActive` | [0x1d18ab42…](https://explorer-test.qday.info/tx/0x1d18ab4243178cd8b840e857e9cc03ec943ffb276c5ba965664fe87fca591fc5) | 5201401 |
<!--/AEVUM-RESULTS-->
