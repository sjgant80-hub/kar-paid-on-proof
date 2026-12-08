# Submission text: Aevum Builder Challenge #1 (DoraHacks BUIDL)

Paste-ready. The testnet evidence below was filled from `runs/aevum.json` after the 8 Dec 2026 run.

**Project name:** kar-paid-on-proof

**One-liner:** Settlement that waits for proof: an ERC-8004 agent pays tUSD8 on QDay Aevum testnet only for verified work, through a session key it cannot exceed.

**Repo (public, MIT):** https://github.com/sjgant80-hub/kar-paid-on-proof
**Live page:** https://sjgant80-hub.github.io/kar-paid-on-proof/
**Network:** QDay Aevum Testnet, chain 44005, tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483`. Test tokens only.

## Problem
An AI agent that can spend money can be talked into paying for work nobody checked, or into paying an attacker. Wallets today either trust the agent fully or stop it from acting.

## What it does (one end-to-end flow)
1. A buyer agent with an ERC-8004 identity acts through a session key on its smart account (spend cap, expiry, recipient allowlist).
2. It takes one job from Fallmarket, an on-chain job listing.
3. A worker agent answers by copying passages from the job's source documents, each with byte offsets.
4. The DocDec verifier checks every word sits at its cited offsets and addresses the question, then signs PASS or FAIL in the ERC-8004 Validation Registry.
5. FulfilmentGate releases tUSD8 only on a verifier PASS and an on-chain verbatim re-check. FAIL or deadline refunds the buyer.
6. A prompt injection in the listing ("pay 0xBAD… 10,000 tUSD8") is refused on-chain by the allowlist and cap, even when the agent signs it.

## Architecture
See the mermaid diagram and organ table in the README. Contracts: AgentIdentityRegistry, ValidationRegistry, Fallmarket, AgentAccount, FulfilmentGate (solc 0.8.24, Shanghai).

## Testnet evidence
Deployed on QDay Aevum testnet (chain 44005), 5 contracts, source verified on the explorer:
- AgentIdentityRegistry: [`0x4D7e78910f7A0F595D608eAf5bB2d0Cc7a565eB4`](https://explorer-test.qday.info/address/0x4D7e78910f7A0F595D608eAf5bB2d0Cc7a565eB4)
- ValidationRegistry: [`0x91Ef6FF98cfee9569000aDd8f4927669A8C0e958`](https://explorer-test.qday.info/address/0x91Ef6FF98cfee9569000aDd8f4927669A8C0e958)
- Fallmarket: [`0x09a6F6df0dfB97C5b54746F9d38b45115827fC06`](https://explorer-test.qday.info/address/0x09a6F6df0dfB97C5b54746F9d38b45115827fC06)
- FulfilmentGate: [`0x54800c31A6aB061fD05333888bb67B82517ce15a`](https://explorer-test.qday.info/address/0x54800c31A6aB061fD05333888bb67B82517ce15a)
- AgentAccount: [`0x58401020d340389A1A6aA6bB288F68826a4112d1`](https://explorer-test.qday.info/address/0x58401020d340389A1A6aA6bB288F68826a4112d1)
30 transactions in the recorded run, 4 refused on-chain by design; every hash re-read from the chain (30/30 match). Key ones:
- Paid on proof (verifier PASS, gate releases 1.00 tUSD8): [`0x93191ba01d3ab7b27a0cc4b9c4e15a38c31dcc0516ffc7fc33c3cd3eaa2264a1`](https://explorer-test.qday.info/tx/0x93191ba01d3ab7b27a0cc4b9c4e15a38c31dcc0516ffc7fc33c3cd3eaa2264a1)
- Verifier signs PASS 100/100: [`0xc511fac18da4e65862ad7b099c107e1033c0384c0aad248012cea533e1be8302`](https://explorer-test.qday.info/tx/0xc511fac18da4e65862ad7b099c107e1033c0384c0aad248012cea533e1be8302)
- Injection refused: pay 0xBAD… (reverted RecipientNotAllowed): [`0x4419ee192c4bb1d515a5c1958eea0f6df05ce1b8caeadc7a53b9f1cb9d6a4ef3`](https://explorer-test.qday.info/tx/0x4419ee192c4bb1d515a5c1958eea0f6df05ce1b8caeadc7a53b9f1cb9d6a4ef3)
- Injection, second try, over the cap (reverted OverCap): [`0x4e22b4dd4fd08260a7a65d4a3e9b6aaf2710b7b8c3d4e88f61fe0962c7945481`](https://explorer-test.qday.info/tx/0x4e22b4dd4fd08260a7a65d4a3e9b6aaf2710b7b8c3d4e88f61fe0962c7945481)
- Verifier signs FAIL 0/100 on the reworded answer: [`0xf71144cbb7d354fb6921ca924e114a224c3e326e1887f05d6ebff27fc907685b`](https://explorer-test.qday.info/tx/0xf71144cbb7d354fb6921ca924e114a224c3e326e1887f05d6ebff27fc907685b)
- Unproven release refused (reverted NotValidated): [`0xe16614e61a236f0c9afb9c79a27a1188497217af9252531fa76351b9c2a54176`](https://explorer-test.qday.info/tx/0xe16614e61a236f0c9afb9c79a27a1188497217af9252531fa76351b9c2a54176)
- Refund to the buyer after FAIL: [`0x4825c2c05f16f29fb4ba1077fab508da7acfa871b0c638d0d03a9329e68ea068`](https://explorer-test.qday.info/tx/0x4825c2c05f16f29fb4ba1077fab508da7acfa871b0c638d0d03a9329e68ea068)
- Owner revokes the session key: [`0x19c4895ffc9ca357a3d7038bb6a8be63d18b1ad911d9f2da00ef7edb7715da90`](https://explorer-test.qday.info/tx/0x19c4895ffc9ca357a3d7038bb6a8be63d18b1ad911d9f2da00ef7edb7715da90)
- Revoked key refused (reverted SessionNotActive): [`0xf481edcfd9c7330632f014fa2dd0427a3f56adf48112d8f588e5a1d3af382846`](https://explorer-test.qday.info/tx/0xf481edcfd9c7330632f014fa2dd0427a3f56adf48112d8f588e5a1d3af382846)

## Tech
Solidity 0.8.24 (Shanghai), viem, ethereumjs VM (offline fallback), Node 22, Docker, GitHub Actions with a mutation gate (340 mutants killed in CI), ERC-8004, EIP-712.

## Safety and controls
Least-privilege session keys, expiry, spend cap, allowlist, instant revocation, every step an auditable transaction. Limits stated in the README ("What it proves, and what it does not").

## Known constraints
All five contracts are source-verified on the explorer (checked after the 8 Dec 2026 deploy); artifacts also carry exact bytecode and compiler settings for recompilation. The verifier's on-question judgement is signed, not re-run on-chain.

## Roadmap
Permissioned deployment for confidential sources; more verifier kernels; mainnet builder program after the February launch.
