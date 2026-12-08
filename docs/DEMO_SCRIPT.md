# Demo script (3 to 5 minutes)
0:00 Problem: agents that spend money get tricked or pay for unchecked work. One sentence.
0:25 Open the live page. Show the Aevum panel: "recorded", contract addresses.
0:50 Walk the run on the explorer: deploy, buyer escrow, worker submit, verifier PASS, release. Click 2 tx hashes.
2:00 The attack: injected "pay 0xBAD…" refused on-chain; unproven release reverts; show decoded revert reasons.
2:45 FAIL path: refund. Revoked session key refused.
3:20 Balance snapshots table: escrow held, released, attacker 0.00 throughout.
3:50 Run it yourself: `node flow.mjs --network local`, `npm test` (134 pass), Docker one-liner.
4:20 Limits (what it proves and does not). Close.
