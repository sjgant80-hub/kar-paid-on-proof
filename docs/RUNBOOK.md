# Reproduce the testnet run

A step-by-step guide to running the whole flow on QDay Aevum testnet (chain 44005) from a fresh clone, and to
checking the recorded run without running anything. Test tokens only: tQDAY and tUSD8 have no monetary value.

## 0. What you need

- Node 22 or newer, and npm.
- git.
- For a fresh run only: a little test gas and test dollars from the QDay faucet (about 0.1 tQDAY and 2 tUSD8 for the
  principal; one faucet claim covers it).

## 1. Check the recorded run (read-only, no keys)

```bash
git clone https://github.com/sjgant80-hub/kar-paid-on-proof && cd kar-paid-on-proof
npm ci
node tools/verify-run.mjs
```

It reads `runs/aevum.json` and asks `https://rpc-test.qday.info` (or `AEVUM_RPC_URL`) for: every receipt (status,
block, gas used, contract address); a replay of every refused transaction at the block before it, with the error
decoded against `artifacts/`; and each party's tUSD8 `balanceOf` at every block the record snapshots. It prints one
MATCH or MISMATCH line per check and a total, and exits 1 on any mismatch.

## 2. Run the flow offline first (SIMULATED)

```bash
node flow.mjs --network local   # a local Shanghai EVM: no keys, no funds, no network
npm test                        # every contract and kernel test
```

This writes `runs/local.json`. It is not the testnet: it deploys and mints its own stand-in for tUSD8 and sends
gas to the worker and the validator, so it has more transactions than a testnet run.

## 3. Make test keys

Use a separate clone if you want to keep a committed record unchanged: a testnet run rewrites `runs/aevum.json`,
`CLAIMS.md`, `README.md`, `docs/SUBMISSION.md` and `index.html`.

```bash
node tools/new-test-keys.mjs    # 4 fresh TEST keys into the git-ignored .env.aevum; prints addresses only
```

The four keys are the principal (deploys, owns the buyer agent and its account, relays the session key's actions),
the worker, the validator and the session key (it only signs). See `.env.example` for the variable names; set
`KAR_KEYS_FILE` to read them from another file. Never reuse a key that holds anything of value.

## 4. Fund the principal

Claim test tokens to the **principal** address the previous step printed, at https://faucet.qday.info/en, or in the
QDay Discord with `/faucet <address>`. The worker and validator need nothing: the principal sends them gas. The
session key never pays gas.

```bash
node tools/wait-funded.mjs <principal address>   # optional: waits until the funds arrive
node tools/aevum-go.mjs --rehearse   # optional: read-only rehearsal, sends nothing
```

## 5. Run it on Aevum

```bash
node tools/aevum-go.mjs
```

It checks the funds, simulates the deployments read-only, runs the whole flow on chain 44005, re-reads every hash
from Aevum's own receipts, sends each contract's source to the explorer for verification, and rewrites the record,
the claims, the README, the submission text and the page from what the chain returned. Or run only the flow with
`node flow.mjs --network aevum`.

With Docker instead of a local Node:

```bash
docker build -t kar-paid-on-proof .
docker run --rm -v "$PWD/runs:/app/runs" --env-file .env.aevum kar-paid-on-proof --network aevum
```

The volume keeps `runs/aevum.json` after the container exits. The image runs as uid 1000: on Linux, make the host's
`runs/` directory writable by that uid.

## 6. Check what you made

```bash
node tools/verify-run.mjs       # your own run, against the chain
node tools/page-parity.mjs      # the page is your record, baked, with the gated kernels inlined
```

Open any hash on https://explorer-test.qday.info: refused transactions show the contract's decoded error.
