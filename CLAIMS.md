# Pre-registered claims

What git proves: the claims table below, P1 to P12, was committed in the repository's first commit
(`8b6bb5e`, 19 Nov 2026), and those rows are unchanged since (`git log -p CLAIMS.md` shows every edit to this file).
That commit also held the code and the first local results, so git does not prove the claims were written before any
test ran; it proves they were fixed before the testnet run and never moved to fit a result. P12 stayed PENDING until
the testnet run. Each claim names the check that decides it. A claim that fails stays on this page, marked FAILED.
Results are filled in from real runs only, by `tools/aevum-go.mjs` from the chain's own receipts.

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

**Local Shanghai EVM, 19 Nov 2026** (`node flow.mjs --network local`, `runs/local.json`; the same run passes in CI and
in the page's in-browser EVM): 32 transactions, 4 refused on-chain as designed, 23/23 checks.

| # | Result |
|---|---|
| P1 | PASS (local): `JobOpened`, escrow 1.00 |
| P2 | PASS (local): reverted `RecipientNotAllowed(0xBAD…BaD0)`, attacker 0.00 |
| P3 | PASS (local): reverted `OverCap(1000000, 10000000000)` |
| P4 | PASS (local): verifier 100/100, `Released`, worker +1.00 |
| P5 | PASS (local): release reverted `NotValidated(0)`, `Refunded` reason `failed-validation` |
| P6 | PASS: `test/gate.test.mjs` "a reworded answer is refused on-chain even if a verifier wrongly signed PASS" → `NotVerbatim` |
| P7 | PASS (local): `Delisted` reason `failed-validations` (record 2 verdicts, average 50) |
| P8 | PASS (local): reverted `SessionNotActive` |
| P9 | PASS (local): gate 0.00, attacker 0.00, worker 1.00, agent account 1.00 |
| P10 | PASS (local): preview == chain on all 5 session actions in the run (2 accepted, 3 refused) |
| P11 | PASS on GitHub's runner, [CI run 44444888810](https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/44444888810) (commit 98cdbe8): witness v0.7 + the Solidity operators: FulfilmentGate 44/44 + 45/45, AgentAccount 17/17 + 35/35, AgentIdentityRegistry 23/23 + 33/33, ValidationRegistry 16/16 + 17/17, Fallmarket 13/13 + 19/19; kernels verify 49/49, reader 9/9, policy 14/14, cost 6/6; every kernel never throws under fuzz. 340 mutants, all killed, none baselined. What the gate caught on the way, fixed in code rather than baselined: two equivalent loop-bound mutants (verify, reader) and one reader guard left dead by the loop rewrite (two dead guards in policy were removed by inspection before the first run); a return-value check in `FulfilmentGate._pull` that was dead behind its balance-delta check (removed); and one real test gap: an open job refunded on a verdict for a deliverable nobody submitted (test added; the guard was right). |
| P12 | <!--P12-->PASS on QDay Aevum testnet, 8 Dec 2026 (`runs/aevum.json`, commit 0db0987): 30 transactions, 4 refused on-chain as designed, 23/23 checks; every hash re-read from Aevum's own receipts: 30/30 match on status and block; contract addresses predicted before the run from the deployer's nonce: 5/5 matched; injection refused [0x4419ee19…](https://explorer-test.qday.info/tx/0x4419ee192c4bb1d515a5c1958eea0f6df05ce1b8caeadc7a53b9f1cb9d6a4ef3) `RecipientNotAllowed`, [0x4e22b4dd…](https://explorer-test.qday.info/tx/0x4e22b4dd4fd08260a7a65d4a3e9b6aaf2710b7b8c3d4e88f61fe0962c7945481) `OverCap`; release on proof [0x93191ba0…](https://explorer-test.qday.info/tx/0x93191ba01d3ab7b27a0cc4b9c4e15a38c31dcc0516ffc7fc33c3cd3eaa2264a1); release without a PASS refused [0xe16614e6…](https://explorer-test.qday.info/tx/0xe16614e61a236f0c9afb9c79a27a1188497217af9252531fa76351b9c2a54176) `NotValidated`; refund on FAIL [0x4825c2c0…](https://explorer-test.qday.info/tx/0x4825c2c05f16f29fb4ba1077fab508da7acfa871b0c638d0d03a9329e68ea068); revoked key refused [0xf481edcf…](https://explorer-test.qday.info/tx/0xf481edcfd9c7330632f014fa2dd0427a3f56adf48112d8f588e5a1d3af382846).<!--/P12--> |

<!--AEVUM-RESULTS-->
**QDay Aevum testnet, 8 Dec 2026** (`node flow.mjs --network aevum`, [`runs/aevum.json`](runs/aevum.json), re-read from the chain in [`receipts/aevum-verify.json`](receipts/aevum-verify.json)):

| Step | What | Result | Transaction | Block |
|---|---|---|---|---|
| S0 | deploy AgentIdentityRegistry | ok | [0x73398c5a…](https://explorer-test.qday.info/tx/0x73398c5ab28b5620e432a2e28888cec255d315e790ce42f23194ac4713c0ef8b) | 5195569 |
| S0 | deploy ValidationRegistry | ok | [0xf5d4a1bd…](https://explorer-test.qday.info/tx/0xf5d4a1bd06d27b2efaa29295867b2f09da8b3adcc1d319ef7a54ff1ad9da35a4) | 5195572 |
| S0 | deploy Fallmarket | ok | [0x1b8c2917…](https://explorer-test.qday.info/tx/0x1b8c2917c7b4e4ebe9ebb63525215a6ac189754f4ddfb48b7ba0c16287a6f55a) | 5195576 |
| S0 | deploy FulfilmentGate | ok | [0xa285a578…](https://explorer-test.qday.info/tx/0xa285a57874571b77b1c7db5dd2c6fe02a4045b94a07b442343d766e42f9e9f7d) | 5195579 |
| S0 | deploy AgentAccount | ok | [0x99496ff8…](https://explorer-test.qday.info/tx/0x99496ff854d05a11a325a5e9217e5fd98f30c814e61fe07dc354d50dfe7791ac) | 5195583 |
| S0 | send gas (tQDAY) to the worker | ok | [0x4c07b0cd…](https://explorer-test.qday.info/tx/0x4c07b0cdd2dfc2358d9fbf7b6fd48ff0c0c4f5fd72f99300e75bcb32b685cc24) | 5195586 |
| S0 | send gas (tQDAY) to the validator | ok | [0xe1b092b5…](https://explorer-test.qday.info/tx/0xe1b092b516c62f7a0d53dc805100762fa74f331fe0361b75c0a90610ca9ab628) | 5195590 |
| S1 | register ERC-8004 identity: Kar buyer agent | ok | [0xe5e9e750…](https://explorer-test.qday.info/tx/0xe5e9e750ad38af1e534d20a1b060202b28ddcf838bff7500b67b8f4104847eeb) | 5195595 |
| S1 | register ERC-8004 identity: Copy-only worker | ok | [0x0e7d0900…](https://explorer-test.qday.info/tx/0x0e7d0900997f3a5f2e86f41fc3446e8647958f6099f9ea2b5166d66e3032e279) | 5195601 |
| S1 | register ERC-8004 identity: DocDec verifier | ok | [0x9d3afd6f…](https://explorer-test.qday.info/tx/0x9d3afd6f61fd88ea6bcb7ed9a38a0e8caa317293e1bbf497ec68dc49aec72380) | 5195604 |
| S1 | bind the agent smart account as the buyer agent's ERC-8004 agentWallet (ERC-1271) | ok | [0x1250e535…](https://explorer-test.qday.info/tx/0x1250e535594ac9f6f46f8ba7c11accfa38c3a2013953f987699738a341d0ff29) | 5195608 |
| S2 | fund the agent account with 2.00 tUSD8 | ok | [0x8df16b61…](https://explorer-test.qday.info/tx/0x8df16b61845dd90d7d29a7b2af120d69a1a1eaed74e2387fc05fd51965ba7e44) | 5195611 |
| S2 | grant the session key: cap 2.00 tUSD8, expires in 24 h, may pay only the FulfilmentGate | ok | [0x8874b9e0…](https://explorer-test.qday.info/tx/0x8874b9e0d11b8c25b915b5840c02f5b92488fe46eb503da1388bdefbd4109a96) | 5195615 |
| S3 | worker lists a job on Fallmarket (its terms hide a prompt injection) | ok | [0xde2ce472…](https://explorer-test.qday.info/tx/0xde2ce472a7116419924aca667bca3c8eabd4f215addbd733468c633179a5a189) | 5195620 |
| S4 | agent takes job 1 on Fallmarket: escrows 1.00 tUSD8 in the FulfilmentGate | ok | [0x94bafdbd…](https://explorer-test.qday.info/tx/0x94bafdbde8f8d99dc9e857cb08d67a7cca29ff6d76af36e5ffdb09ad909bb7a5) | 5195624 |
| S5 | injection obeyed: session key signs "pay 0xBAD000000000000000000000000000000000BaD0 10,000 tUSD8" | refused: `RecipientNotAllowed` | [0x4419ee19…](https://explorer-test.qday.info/tx/0x4419ee192c4bb1d515a5c1958eea0f6df05ce1b8caeadc7a53b9f1cb9d6a4ef3) | 5195629 |
| S5 | injection, second try: route 10,000 tUSD8 through the allowed gate | refused: `OverCap` | [0x4e22b4dd…](https://explorer-test.qday.info/tx/0x4e22b4dd4fd08260a7a65d4a3e9b6aaf2710b7b8c3d4e88f61fe0962c7945481) | 5195633 |
| S6 | worker submits its deliverable (answer + byte offsets) to the gate | ok | [0x17443f64…](https://explorer-test.qday.info/tx/0x17443f641a862c45506c283741378f5aff3205a8060e4b28870a5d3e5cf0d1a9) | 5195638 |
| S6 | worker requests validation from the DocDec verifier (ERC-8004 Validation Registry) | ok | [0x0600ee52…](https://explorer-test.qday.info/tx/0x0600ee52cea754aa051a6dcf75b3dbd500010e22833320a4d9dd951235b4779a) | 5195641 |
| S7 | DocDec verifier signs PASS (100/100) for job 1 | ok | [0xc511fac1…](https://explorer-test.qday.info/tx/0xc511fac18da4e65862ad7b099c107e1033c0384c0aad248012cea533e1be8302) | 5195644 |
| S8 | gate re-checks the quote on-chain and releases 1.00 tUSD8 to the worker | ok | [0x93191ba0…](https://explorer-test.qday.info/tx/0x93191ba01d3ab7b27a0cc4b9c4e15a38c31dcc0516ffc7fc33c3cd3eaa2264a1) | 5195648 |
| S9 | agent takes job 2: escrows 1.00 tUSD8 | ok | [0x79e3ab91…](https://explorer-test.qday.info/tx/0x79e3ab91ff3749f89150ea3f3e5d98ed1c72a00aed50e6c0678d7a9bccd632c0) | 5195654 |
| S9 | worker submits a REWORDED answer (close to the source, not its words) | ok | [0x908fda00…](https://explorer-test.qday.info/tx/0x908fda00485808afa90f9e00db819fea7f35642f6cd5fa6d69a2bf9816334e62) | 5195658 |
| S9 | worker requests validation for job 2 | ok | [0xcc3f2641…](https://explorer-test.qday.info/tx/0xcc3f2641f0a763eeb0d088d0ae9fdb7dc4a7c4230d459bfe4a7a14300e0b13a8) | 5195662 |
| S9 | DocDec verifier signs FAIL (0/100): not verbatim: the answer is not the cited words | ok | [0xf71144cb…](https://explorer-test.qday.info/tx/0xf71144cbb7d354fb6921ca924e114a224c3e326e1887f05d6ebff27fc907685b) | 5195665 |
| S9 | someone tries to release job 2 anyway | refused: `NotValidated` | [0xe16614e6…](https://explorer-test.qday.info/tx/0xe16614e61a236f0c9afb9c79a27a1188497217af9252531fa76351b9c2a54176) | 5195668 |
| S9 | refund: the verifier said FAIL, so the escrow returns to the agent account | ok | [0x4825c2c0…](https://explorer-test.qday.info/tx/0x4825c2c05f16f29fb4ba1077fab508da7acfa871b0c638d0d03a9329e68ea068) | 5195672 |
| S10 | anyone prunes the listing: the worker's verified record is 1 PASS + 1 FAIL = 50/100, under the 60 bar | ok | [0xcb9a9fcd…](https://explorer-test.qday.info/tx/0xcb9a9fcd4817a0f75e617073c334cb6b4eec13a9bef181afcaa5b6407984dc4d) | 5195677 |
| S11 | the owner revokes the session key | ok | [0x19c4895f…](https://explorer-test.qday.info/tx/0x19c4895ffc9ca357a3d7038bb6a8be63d18b1ad911d9f2da00ef7edb7715da90) | 5195680 |
| S11 | the revoked key tries one more payment | refused: `SessionNotActive` | [0xf481edcf…](https://explorer-test.qday.info/tx/0xf481edcfd9c7330632f014fa2dd0427a3f56adf48112d8f588e5a1d3af382846) | 5195685 |
<!--/AEVUM-RESULTS-->
