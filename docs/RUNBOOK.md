# Runbook: from "not deployed" to submitted (deadline 11 Dec 2026 08:00 London / 08:00 UTC)

Status 8 Dec 2026: steps 1 to 2 done (funded, `node tools/aevum-go.mjs` ran: 30 transactions, 30/30 re-read from chain, 5 contracts source-verified). Step 3 is a local commit awaiting Simon's push. Steps 4 to 5 are Simon's.

Done by Simon (money/identity steps, not automatable by agents):
1. Fund the principal (testnet tokens, no value): claim at https://faucet.qday.info/en to
   `0x622bfb7Ff057cE06DC50f38715d8Dd8291cdfCfa` (about 0.1 tQDAY + 2 tUSD8 needed). Alt: Discord `/faucet <address>` (1 tQDAY + 5 tUSD8).
2. Tell Kar "funded". Kar runs, in C:\Users\sjgan\kar-trust-layer: `node tools/aevum-go.mjs` (it checks funds, dry-runs, sends the flow, re-reads every hash, rewrites README addresses + CLAIMS + page).
3. Review the diff, commit, push to main (Pages redeploys; CI should stay green).
4. Record a 3 to 5 minute screen demo (script in DEMO_SCRIPT.md).
5. On DoraHacks (logged in as you): open the hackathon, "Submit BUIDL", paste docs/SUBMISSION.md, add repo + live page + video, press submit. Confirm the registration shows as joined.
