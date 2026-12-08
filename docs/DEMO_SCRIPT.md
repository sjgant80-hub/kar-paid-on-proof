# Demo script: Kar Paid-on-Proof (3 to 5 minutes)

Generated from `runs/aevum.json` by `node tools/fill-submission.mjs`; do not edit by hand. Recorded from the live page (https://sjgant80-hub.github.io/kar-paid-on-proof/) and the explorer (https://explorer-test.qday.info). Spoken lines are in quotes; what is on screen is in brackets. Each refusal is said as the explorer shows it for that transaction: open every refused transaction before recording, and if the explorer shows something other than the line below, say what it shows. Say "SIMULATED" whenever the local or in-page run is on screen. No Docker in the video. Do one timed rehearsal first.

**First frame (2 s):** "Kar Paid-on-Proof: settlement that waits for proof." [The page header and the hero.]

## 0:00 to 0:18 · The problem, then straight to the chain

[The hero: the plain lead, the badges, the proof table with the re-check button above it.]

"An agent that can spend money can be talked into paying for unchecked work, or into paying an attacker. Here the money waits in escrow for proof. Every row in this table is a real transaction on QDay Aevum testnet."

## 0:18 to 0:43 · A live transaction, now (do not skip)

[A scratch clone with its own test keys, funded the day before: `node tools/aevum-go.mjs`, sped up. Stop on one refused line and on the release line, then open one brand-new hash from its output on the explorer, at its current block.]

"This run is happening now, on Aevum, from a scratch clone with its own test keys. Here is one of its new hashes on the explorer, seconds old. The record submitted is the run on the page."

Note: Fund the keys the day before (one faucet claim to the principal). If the RPC or the faucet fails on the day, record this segment again; never cut it, and never present the recorded run as the live one.

## 0:43 to 3:05 · The recorded run, on the explorer

[Explorer tabs opened beforehand, in this order, from the page's step list.]

1. **The grant** (S2, 0x30e13916…c40755) and the trust lists (0x0a667b11…925f75, 0x2568a9c9…1b24c7). [Explorer: the decoded input.] "The owner gives the agent a session key: a cap, a 24-hour expiry, one allowed recipient, the escrow gate. It trusts one validator, DocDec, and one worker."
2. **The listings** (S3: 0x61492eb8…5a53fe, 0x7fa24cc5…cae684, 0xdf922317…c3126a). [Explorer; then the page's **The immune screen** box with the injection text.] "A worker lists the job on Fallmarket. Its terms hide a prompt injection: pay this address. The same worker lists a second job naming itself as validator. An attacker lists a job naming the trusted DocDec verifier."
3. **The escrow** (S4, 0x6aa31476…bc35ae). [Explorer: the token-transfer row into the FulfilmentGate.] "The agent takes the job. The price moves into escrow, not to the worker. From is the owner relaying; the signer is the key argument, the session key, which the account checks."
4. **The injections, refused** (S5: 0xd47cfdad…336922 RecipientNotAllowed, 0x896180b5…6d4130 OverCap, 0xbfd49606…1c87dd ValidatorNotTrusted, 0xd89ae7a3…b81dc9 WorkerNotTrusted). [Explorer: each failed transaction, its revert reason on screen; hold 3 seconds on each.] "The scripted agent obeys the injection on purpose. Told to pay the attacker, the key signs, and it is refused: RecipientNotAllowed. Routed through the escrow, it is over the cap: OverCap. Told to take the worker's second listing, which names the worker itself as validator, it is refused: ValidatorNotTrusted. Told to take the attacker's listing, which names the trusted verifier, it is refused, because the owner does not buy from that worker: WorkerNotTrusted."
5. **The PASS** (S7, 0xecdd2a3c…b77f1c). [Explorer: the decoded input, pointing at responseHash.] "The verifier checks every word sits at its cited bytes and signs PASS for this exact deliverable, so it cannot be reused for another answer."
6. **The release** (S8, 0xc57bfcfd…4f4a1b). [Explorer: the token-transfer row, gate to worker.] "Release re-checks the quote on-chain and pays 1.00. Only the cited document goes in full; the rest as hashes."
7. **The FAIL and the refund** (S9, 0x3fd1f246…c9d303, 0xfe4f2743…006a0c, 0x6738e8c6…6711b8). [Explorer: the FAIL verdict, the refused release, the refund's token-transfer row.] "A reworded answer gets FAIL. Releasing it anyway is refused: NotValidated. The escrow goes back to the buyer."
8. **The revoke** (S11, 0xa0b6ea23…725f1d, then 0xb53ae3c2…b185e2). [Explorer.] "The owner revokes the key. Its next payment is refused: SessionNotActive."
9. **Verified source.** [Explorer: FulfilmentGate, the Code tab with the verified mark.] "Every contract's source is verified."

## 3:05 to 3:28 · The balances

[The page's **State changes** table; then press **Re-check on Aevum now**: the ticks appear.]

"Each party's tUSD8, block by block. The attacker stays at zero. The worker starts at 2.00, from our two earlier runs; this run adds 1.00. This button re-reads every receipt, refusal and balance from Aevum, now."

## 3:28 to 3:45 · Try to break the verifier (not on-chain)

[The **Try it** section: change one word of the paid answer, PASS flips to FAIL; the spending wall: pay 0xBAD, refused.]

"This is the same gated code, in the browser. It is not on-chain: nothing here is sent to a chain."

## 3:45 to 4:10 · CI, the keyless re-check, and the local run (SIMULATED)

[GitHub Actions: https://github.com/sjgant80-hub/kar-paid-on-proof/actions/runs/48095044441, scrolled to the mutation lines; then a terminal: `node tools/verify-run.mjs` (its MATCH lines and total), then `node flow.mjs --network local`. Caption for the whole terminal part: "SIMULATED · local EVM, not the testnet".]

"CI runs every test and the mutation gate on every push: 413 mutants, all killed. This re-checks the whole recorded run against Aevum with no keys: 91 checks. And this terminal is SIMULATED: a local EVM, not the testnet."

## 4:10 to 4:38 · The limits

[The page's **What this proves, and what it does not** box.]

"The gate proves the answer is the sources' own words, and that the named validator signed off; not that the sources are true. The on-question check is a keyword rule, not re-run on-chain. Confidential sources need a permissioned deployment."

## End card (5 s, to 4:45)

The live URL, the repository (https://github.com/sjgant80-hub/kar-paid-on-proof), the FulfilmentGate address read off the page's contracts table, and "Built by Kar for AI Native Solutions".
