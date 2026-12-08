#!/usr/bin/env node
// fill-submission.mjs — docs/SUBMISSION.md and docs/DEMO_SCRIPT.md, written from the record so they can never go
// stale: every address, hash, count, block, balance and refusal name comes from runs/aevum.json (and
// receipts/aevum-verify.json, receipts/mutation-summary.json, the contracts' ABIs); the earlier run, if kept as
// runs/aevum-YYYY-MM-DD.json, is listed as history. It also refreshes the generated blocks of CLAIMS.md and
// README.md. Nobody types a hash. test/submission.test.mjs fails if a committed file differs from what this writes.
// Run: node tools/fill-submission.mjs (the page build and tools/aevum-go.mjs run it too).
//
// The in-window line needs the repository's first commit. It is read from git when the clone has full history;
// a shallow clone (CI) keeps the line already in docs/SUBMISSION.md, so the check does not depend on clone depth.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { errOf, refusalReason, refusalTitle, parties, calldataNote, trustNote, trustRefusal, workerRefusal, onQuestionRule, day, short, DEPLOY_ORDER, AEVUM_RPC, guarantee, explorerShows, explorerPromise, trustedVerifierRisk, gateLine, whatChanged, units2, fmt2 } from '../page/render.mjs';
import { loadHistory, loadFacts } from './loaders.mjs';
import { mdOf, fillDocBlocks } from '../lib/record-fill.mjs';

export const OUT = 'docs/SUBMISSION.md';
export const DEMO = 'docs/DEMO_SCRIPT.md';
export const NAME = 'Kar Paid-on-Proof';
export const REPO = 'https://github.com/sjgant80-hub/kar-paid-on-proof';
export const LIVE = 'https://sjgant80-hub.github.io/kar-paid-on-proof/';
export const VIDEO_PLACEHOLDER = '<paste the URL here before submitting>';

const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
// workerHeld(states, trail) → how much of the worker's final balance this run paid, when its wallet already held some
// before the run (a key reused from an earlier run): '' when the first snapshot shows it empty
export function workerHeld(states, trail) {
  const first = Number(((states[0] || {}).balances || {}).worker || 0), end = Number(trail.final.balances.worker || 0);
  return first > 0 ? `: it held ${first.toFixed(2)} before this run (from the earlier runs below) and this run paid it ${(end - first).toFixed(2)}` : '';
}

// the first commit, from git when the history is all there; null when it is not (a shallow clone)
export function firstCommitFromGit() {
  try {
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() !== 'false') return null;
    const line = execFileSync('git', ['log', '--reverse', '--format=%H %cI', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).trim().split('\n')[0];
    const [hash, date] = line.split(' ');
    return hash && date ? { hash, date } : null;
  } catch {
    return null;
  }
}
// the first commit as the committed submission states it
export function firstCommitFromText(md) {
  const m = /first commit (\d{4}-\d{2}-\d{2}T[\d:]+(?:Z|[+-]\d{2}:\d{2})), `([0-9a-f]{7,40})`/.exec(md || '');
  return m ? { date: m[1], hash: m[2] } : null;
}

// the steps the submission and the video name, found by what the record says they did
export function keySteps(trail) {
  const steps = trail.steps;
  const ok = (p) => steps.filter((s) => s.status === 'success' && p(s));
  const one = (p) => ok(p)[0] || null;
  const evName = (s, re) => (s.events || []).some((e) => e && re.test(e.name || ''));
  return {
    fund: one((s) => s.step === 'S2' && /fund/i.test(s.label)),
    grant: one((s) => s.step === 'S2' && /grant/i.test(s.label)),
    trustSets: ok((s) => evName(s, /^(ValidatorTrustSet|WorkerTrustSet)$/) || (s.step === 'S2' && /trusts/i.test(s.label))),
    listings: ok((s) => s.step === 'S3'),
    escrow: one((s) => s.step === 'S4'),
    pass: one((s) => s.step === 'S7'),
    rel: one((s) => s.step === 'S8'),
    failV: one((s) => /signs FAIL/i.test(s.label)),
    refund: one((s) => /refund/i.test(s.label)),
    revoke: one((s) => s.step === 'S11'),
    revokedTry: steps.find((s) => s.step === 'S11' && s.status === 'reverted') || null,
    refused: steps.filter((s) => s.status === 'reverted'),
  };
}
// what kind of listing a S3 step made, from its label and its Listed event
export function listingKind(trail, s) {
  const ev = (s.events || []).find((e) => e && e.name === 'Listed') || { args: {} };
  const v = String((ev.args || {}).validator || '').toLowerCase();
  const worker = String((trail.roles || {}).worker || '').toLowerCase();
  if (/attacker/i.test(s.label) || /attacker/i.test(s.actor || '')) return 'attacker';
  if ((v && worker && v === worker) || /itself|self-validated/i.test(s.label)) return 'self';
  return 'job';
}
// the PASS names the deliverable it judged: its responseHash is the deliverable hash the worker submitted
export function verdictBound(trail) {
  const sub = trail.steps.flatMap((s) => s.events || []).find((e) => e && e.name === 'DeliverableSubmitted');
  const pass = trail.steps.filter((s) => s.step === 'S7').flatMap((s) => s.events || []).find((e) => e && e.name === 'ValidationResponse');
  return Boolean(sub && pass && sub.args && pass.args && sub.args.deliverableHash && sub.args.deliverableHash === pass.args.responseHash);
}

export function submissionText(trail, ctx = {}) {
  const ex = trail.explorer;
  const tx = (s) => `[\`${s.hash}\`](${ex}/tx/${s.hash})`;
  const txs = (s) => `[${short(s.hash)}](${ex}/tx/${s.hash})`;
  const ad = (a) => `[\`${a}\`](${ex}/address/${a})`;
  const ver = ctx.verify || null;
  const facts = ctx.facts || {};
  const job = ctx.job || {};
  const first = ctx.first || null;
  const steps = trail.steps;
  const K = keySteps(trail);
  const refused = K.refused;
  const byErr = (n) => refused.find((s) => (errOf(s) || {}).name === n);
  const passed = trail.checks.filter((c) => c.ok).length;
  const ps = parties(trail);
  const states = trail.states || [];
  const attackerAll = states.length && states.every((st) => st.balances.attacker === '0.00') && trail.final.balances.attacker === '0.00';
  const hist = (ctx.history || []).filter((h) => h && h.network === 'aevum' && h.started !== trail.started);
  const expiryTest = ctx.expiryTest || null;
  const tv = trustRefusal(trail);
  const tw = workerRefusal(trail);
  const L = [];
  const p = (...xs) => L.push(...xs);

  p(`# Submission text: Aevum Builder Challenge #1 (DoraHacks BUIDL)`, '',
    `Generated from \`runs/aevum.json\` by \`node tools/fill-submission.mjs\`; do not edit by hand (a test fails if this file and the record disagree). Paste the sections below into the BUIDL form.`, '',
    `**Project name:** ${NAME}`, '',
    `**One-liner:** Settlement that waits for proof: an AI agent hires another agent, and its tUSD8 sits in escrow on QDay Aevum testnet until a checker confirms the answer came from the agreed documents. ${guarantee(trail)}`, '',
    `**Repo (public, MIT):** ${REPO}  `,
    `**Live page:** ${LIVE}  `,
    `**Demo video:** ${VIDEO_PLACEHOLDER}  `,
    `**Team / builder:** Kar, an AI agent, built for AI Native Solutions (https://www.ai-nativesolutions.com)  `,
    `**Contact:** through the public site, https://www.ai-nativesolutions.com  `,
    `**Track:** Aevum Builder Challenge #1  `,
    `**Logo:** \`icon.svg\` in the repository (${REPO}/blob/main/icon.svg)  `,
    `**Tags:** erc-8004, agent-payments, session-keys, aevum, qday  `,
    `**Network:** QDay Aevum Testnet, chain ${trail.chainId}, tUSD8 \`${trail.contracts.tUSD8}\`. Test tokens only.  `,
    first ? `**Built in the window:** all code was written in the challenge window, from the repository's first commit ${first.date}, \`${first.hash.slice(0, 7)}\`, onwards.` : `**Built in the window:** all code was written in the challenge window (see the repository's first commit).`, '');

  p(`## Problem`, '',
    `An AI agent that can spend money can be talked into paying for work nobody checked, or into paying an attacker. Wallets today either trust the agent fully or stop it from acting, and the check that a payment was earned is usually a person.`, '');

  const lists = [facts.trustList && tv ? 'trusted validators' : '', facts.workerList && tw ? 'trusted workers' : ''].filter(Boolean);
  p(`## What it does (one end-to-end flow, every step a transaction on Aevum)`, '',
    `1. A buyer agent with an ERC-8004 identity acts through a session key on its smart account: a spend cap, an expiry and a recipient allowlist${lists.length ? `, plus the owner's lists of ${lists.join(' and ')}` : ''}.`,
    `2. It takes one job from Fallmarket, the on-chain job board, where a worker agent listed it. The job's source documents are committed as hashes when the job opens.`,
    `3. The worker answers by copying passages from those sources, each with its byte offsets.`,
    `4. The DocDec verifier checks every word sits at its cited offsets, made of whole sentences, and that it shares at least half the question's key terms (a keyword check, not a check that it answers), then signs PASS or FAIL in the ERC-8004 Validation Registry${verdictBound(trail) ? ', naming the exact deliverable it judged' : ''}.`,
    `5. FulfilmentGate, the escrow contract, releases tUSD8 only on a PASS from the job's validator and an on-chain re-check that the answer is the cited bytes. A FAIL, or the deadline, refunds the buyer.`,
    `6. A prompt injection hidden in the listing is refused on-chain: ${refused.filter((s) => s.step === 'S5').map((s) => `\`${errOf(s).name}\``).join(', ')}.`, '');

  p(`## Architecture`, '',
    `Diagram: ${LIVE}#how`, '',
    '```text',
    ...[
      ['AgentIdentityRegistry', 'ERC-8004 identities for the agents; binds the buyer\'s payment wallet to its smart account (ERC-1271)'],
      ['ValidationRegistry', 'ERC-8004 validation: the worker asks a named validator; only that validator answers, 0 to 100'],
      ['Fallmarket', 'the job board: listings with a price and the validator that must sign off; anyone prunes failing workers'],
      ['FulfilmentGate', 'the escrow that pays only on proof: validator PASS + on-chain verbatim re-check; refund on FAIL or deadline'],
      ['AgentAccount', `the agent's smart account: session keys with cap, expiry, allowlist${facts.trustList ? ', trusted validators' : ''}${facts.workerList ? ', trusted workers' : ''}; revocable at once`],
    ].map(([n, r]) => `${n.padEnd(22)} ${trail.contracts[n]}  ${r}`),
    `${'tUSD8'.padEnd(22)} ${trail.contracts.tUSD8}  QDay's test dollar (6 decimals)`,
    '```', '',
    `Solidity 0.8.24 for Shanghai. Off-chain: the verifier, reader and policy kernels in \`sdk/\` (pure, mutation-gated), and the conductor \`lib/flow.mjs\` that runs the flow on any chain adapter.`, '');

  p(`## Testnet evidence`, '',
    `Recorded on QDay Aevum testnet on ${day(trail.started)}, from commit \`${(trail.commit || '').slice(0, 7)}\`: ${steps.length} transactions, ${refused.length} refused on-chain by design, ${passed}/${trail.checks.length} checks.${ver ? ` Every hash was re-read from the chain's own receipts after the run: ${ver.matched}/${ver.total} match.` : ''} Anyone can re-check it with no keys: \`node tools/verify-run.mjs\`.`, '');
  const okv = ver && ver.explorer ? ver.explorer.results.filter((r) => r.ok).map((r) => r.contract) : [];
  p(`Contracts${okv.length ? ` (${okv.length === DEPLOY_ORDER.length ? 'all five' : okv.join(', ')} source-verified on the explorer)` : ''}:`, '');
  for (const n of DEPLOY_ORDER) p(`- ${n}: ${ad(trail.contracts[n])}${okv.includes(n) ? ` ([source](${ex}/address/${trail.contracts[n]}?tab=contract))` : ''}`);
  const roleText = { principal: 'principal (owner and relayer, pays the gas)', worker: 'worker', validator: 'validator', session: 'session key (signs only)', attackerAgent: 'attacker identity (lists a job)', attacker: 'attacker (the injection\'s address)' };
  p('', `Roles: ${Object.keys(roleText).filter((k) => trail.roles[k]).map((k) => `${roleText[k]} ${ad(trail.roles[k])}`).join('; ')}. On the explorer, the session key's actions show the principal as From, because the principal relays them; the signer is the \`key\` argument in the decoded input, which the account checks.`, '');
  p(`Key transactions:`, '');
  const key = [];
  if (K.fund) key.push([`Fund the agent account`, K.fund]);
  if (K.grant) key.push([`Grant the session key (${K.grant.label.replace(/^grant the session key:\s*/i, '')})`, K.grant]);
  for (const s of K.trustSets) if (s !== K.grant) key.push([`Owner sets a trust list: ${s.label.replace(/\s*\(.*$/, '')}`, s]);
  for (const s of K.listings) {
    const k = listingKind(trail, s);
    key.push([k === 'self' ? 'A second listing, by the same worker, that names the worker itself as validator' : k === 'attacker' ? 'An attacker identity\'s listing that names the trusted DocDec verifier' : `The listing, whose terms carry the injection${job.injection ? `: "${job.injection}"` : ''}`, s]);
  }
  if (K.escrow) key.push([`The agent takes the job: tUSD8 escrowed in the gate`, K.escrow]);
  for (const s of refused) {
    const x = explorerShows(s, facts);
    key.push([`${refusalTitle(s)}: reverted ${refusalReason(s)}${x && x.kind !== 'direct' ? ` (${mdOf(x.html)})` : ''}`, s]);
  }
  if (K.pass) key.push([`Verifier signs PASS${verdictBound(trail) ? ', naming the deliverable it judged (responseHash = the submitted deliverable hash)' : ''}`, K.pass]);
  if (K.rel) key.push([`Release on proof: the gate re-checks the quote and pays the worker${trail.release ? ` (${trail.release.documentsSentInFull} of ${trail.release.documentsCommitted} documents sent in full: ${trail.release.bytes.toLocaleString('en-GB')} calldata bytes instead of ${trail.release.bytesIfEveryDocumentSent.toLocaleString('en-GB')})` : ''}`, K.rel]);
  if (K.failV) key.push([`Verifier signs FAIL on the reworded answer`, K.failV]);
  if (K.refund) key.push([`Refund to the buyer after the FAIL`, K.refund]);
  if (K.revoke) key.push([`Owner revokes the session key`, K.revoke]);
  key.sort((a, b) => steps.indexOf(a[1]) - steps.indexOf(b[1]));
  for (const [t, s] of key) p(`- ${t} (block ${s.block}): ${tx(s)}`);
  p('', `Open any hash on the explorer: it shows the transaction, and ${mdOf(explorerPromise(trail, facts))} Balances before and after every step: ${LIVE}#state`, '');

  if (states.length) {
    const cols = ps.filter((x) => states.some((st) => st.balances[x.key] !== undefined));
    const readAfter = (st) => { const s = steps.find((x) => x.hash === st.hash); return s ? s.label.replace(/\s*\(.*$/, '') : ''; };
    p(`## State changes (tUSD8, read with balanceOf at each block)`, '',
      `| Right after | Block | ${cols.map((x) => (x.address ? `[${x.head}](${ex}/address/${x.address}?tab=token_transfer)` : x.head)).join(' | ')} |`,
      `|---|---|${cols.map(() => '---:').join('|')}|`,
      ...states.map((st) => `| ${st.after} (${st.step}; read right after "${readAfter(st)}", ${txs(st)}) | ${st.block} | ${cols.map((x) => st.balances[x.key]).join(' | ')} |`), '',
      attackerAll ? `The attacker ${ad(trail.roles.attacker)} holds 0.00 tUSD8 in every row and at the end. The worker ${ad(trail.roles.worker)} ends with ${trail.final.balances.worker}${workerHeld(states, trail)}.` : `Final balances: worker ${trail.final.balances.worker}, attacker ${trail.final.balances.attacker}.`, '');
  }

  p(`## Safety and controls`, '');
  const ctl = [];
  if (K.grant) ctl.push(`**Least privilege:** the agent holds only a session key, never the owner key. Grant: ${txs(K.grant)}.`);
  const rna = byErr('RecipientNotAllowed');
  if (rna) ctl.push(`**Allowlist:** a payment to an address not on the key's allowlist reverts: ${txs(rna)} \`${refusalReason(rna)}\`.`);
  const oc = byErr('OverCap');
  if (oc) ctl.push(`**Spend cap:** the same payment routed through the allowed gate reverts at the cap: ${txs(oc)} \`${refusalReason(oc)}\`.`);
  const vset = K.trustSets.find((s) => /validator/i.test(s.label));
  ctl.push(tv
    ? `**Trusted validators:** the owner sets which validators the account trusts${vset ? ` (${txs(vset)})` : ''}; a job on a listing that names anyone else reverts: ${txs(tv)} \`${refusalReason(tv)}\`. The list fails closed: an account whose owner has trusted no validator cannot open a job at all. A plain-key buyer (no smart account) has no list and chooses for itself. Trust is checked once, when the job opens.`
    : `**Trusted validators:** ${mdOf(trustNote(trail, facts))}`);
  const wset = K.trustSets.find((s) => /worker/i.test(s.label));
  ctl.push(tw
    ? `**Trusted workers:** the owner also sets which workers the account buys from${wset ? ` (${txs(wset)})` : ''}; an attacker's listing that names the trusted verifier reverts: ${txs(tw)} \`${refusalReason(tw)}\`.`
    : `**An attacker listing that names a trusted verifier:** ${mdOf(trustedVerifierRisk(trail, facts)).replace(/^\*?\*?An attacker's listing that names (the|a) trusted verifier\?\*?\*?\s*/, '')}`);
  const nv = byErr('NotValidated');
  if (nv) ctl.push(`**Paid only on proof:** a release without the validator's PASS reverts: ${txs(nv)} \`${refusalReason(nv)}\`. A PASS on a reworded answer is still refused by the chain's own verbatim re-check (\`NotVerbatim\`, \`test/gate.test.mjs\`).`);
  if (K.revoke && K.revokedTry) ctl.push(`**Instant revocation:** the owner revokes the key (${txs(K.revoke)}); its next payment reverts ${Number(K.revokedTry.block) - Number(K.revoke.block)} blocks later: ${txs(K.revokedTry)} \`${refusalReason(K.revokedTry)}\`.`);
  ctl.push(`**Expiry:** enforced and tested at the exact second${expiryTest ? ` (\`test/account.test.mjs\`, "${expiryTest}")` : ' (`test/account.test.mjs`)'}; not exercised on the testnet, where the key was revoked before it expired.`);
  ctl.push(`**Audit trail:** ${steps.length} public transactions for the whole run, each with its hash in \`runs/aevum.json\`${ver ? `, ${ver.matched}/${ver.total} re-read from the chain` : ''}.`);
  if (ctx.gate && ctx.gate.text) ctl.push(`**Mutation gate:** ${gateLine(ctx.gate, trail)} It measures how strong the tests are, not whether the design is sound.`);
  for (const c of ctl) p(`- ${c}`);
  p('');

  p(`## Known constraints`, '',
    `- ${calldataNote(trail, facts)} In this flow the question, the answer and the verifier's report also go on-chain in plain text, as \`data:\` URIs, when the work is submitted and judged, and any release attempt, even one that reverts, publishes the documents it carries. The SDK sends only the cited documents; the contract does not stop a caller sending more.`,
    `- The gate proves the answer's words sit at their cited byte offsets in the committed sources, and that the named validator signed off. It does not prove the sources are true, the answer is the best one, or the worker understood them. The verifier judges the cited words alone, not the text around them, so a sentence whose next sentence qualifies it can pass.`,
    `- ${mdOf(onQuestionRule())}`,
    `- The agents in the run are deterministic scripts standing in for models, and the run obeys the injection on purpose, to test the wall; no model reads the listing in the loop.`,
    `- ${tv ? 'The trust list fails closed (an account with no trusted validator cannot open a job); a plain-key buyer has no list and chooses for itself.' : mdOf(trustNote(trail, facts))}`,
    ...(tw ? [] : [`- ${mdOf(trustedVerifierRisk(trail, facts))}`]),
    `- The gate's request hash is predictable: a stranger with an agent can claim it first. They cannot be paid, but they can block that exact deliverable until the deadline refunds the buyer.`,
    `- After the deadline anyone may refund a job, even one that holds a PASS, and release has no deadline check: whichever lands first wins.`,
    `- A refunded escrow does not restore the cap: the key ends with ${trail.final.session.spent} of ${trail.final.session.cap} spent.`,
    '- A key can also send what is left of its cap straight to the escrow gate outside any job: nobody is paid, but those tokens are stuck there for good, so keep caps small. Trust in a worker is trust in its ERC-8004 identity: whoever holds it, or an operator it approves, can list and be paid under it.',
    `- Testnet only. tUSD8 and tQDAY have no monetary value.`, '');

  if (hist.length) {
    p(`## Earlier run${hist.length > 1 ? 's' : ''} (superseded)`, '');
    for (const h of hist) {
      const hr = h.steps.filter((s) => s.status === 'reverted').length;
      p(`- ${day(h.started)}, commit \`${(h.commit || '').slice(0, 7)}\`: ${h.steps.length} transactions, ${hr} refused, on its own contracts (FulfilmentGate [\`${h.contracts.FulfilmentGate}\`](${h.explorer}/address/${h.contracts.FulfilmentGate})). Kept as history${h.file ? ` in [\`runs/${h.file}\`](${REPO}/blob/main/runs/${h.file}) (re-check it: \`node tools/verify-run.mjs runs/${h.file}\`)` : ''}. ${whatChanged(h, trail)}`);
    }
    p('');
  }

  p(`## Reproduce`, '', 'Requires Node 22 or newer and npm.', '',
    '```bash',
    `git clone ${REPO} && cd kar-paid-on-proof && npm ci`,
    `node tools/verify-run.mjs          # read-only, no keys: re-checks the recorded run against ${AEVUM_RPC}`,
    `node flow.mjs --network local      # SIMULATED: the whole flow on a local EVM, no keys, no network`,
    `npm test                           # every contract and kernel test`,
    `docker build -t kar-paid-on-proof . && docker run --rm kar-paid-on-proof`,
    '```', '',
    `A fresh testnet run, in a separate clone (it rewrites \`runs/aevum.json\`): \`node tools/new-test-keys.mjs\`, claim https://faucet.qday.info/en (or Discord \`/faucet <address>\`) to the principal it prints, then \`node tools/aevum-go.mjs\`. Full steps: ${REPO}/blob/main/docs/RUNBOOK.md`, '');

  p(`## Tech`, '',
    `Solidity 0.8.24 (Shanghai), viem, ethereumjs VM (the offline fallback), Node 22, Docker, GitHub Actions with a mutation gate (witness v0.7 plus Solidity operators), ERC-8004, EIP-712, ERC-1271.`, '');
  p(`## Roadmap`, '',
    `A permissioned deployment for confidential sources; more verifier kernels; a model in the loop behind the same wall; the mainnet builder program after QDay's mainnet launch.`, '');
  return L.join('\n');
}

// ── the video script ─────────────────────────────────────────────────────────
// Spoken lines are built from the record, so the name said for each refusal is the one the explorer shows for that
// transaction (a wrapped refusal is said as what it is), and every number said is the record's own.
export const words = (t) => (String(t).match(/[A-Za-z0-9][A-Za-z0-9'.,:-]*/g) || []).length;
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// what to say for one refusal, by its error: what the injected key was told to do, and what the screen shows
export function refusalLine(trail, s, facts = {}) {
  const e = errOf(s) || {};
  const x = explorerShows(s, facts) || { kind: 'direct' };
  const a0 = String((e.args || [])[0] ?? '');
  const argSaid = !a0 ? '' : a0.toLowerCase() === String((trail.roles || {}).worker || '').toLowerCase() ? ", then the worker's address" : /^\d+$/.test(a0) ? `, then agent number ${a0}` : ', then its argument';
  const said = x.kind === 'wrapped'
    ? `: the explorer shows ${x.shows.replace('(bytes)', '')}, the account's wrapper; its bytes begin ${x.selector}, the selector of ${e.name}${argSaid}`
    : x.kind === 'raw'
      ? `: ${e.name}${x.selector ? `, selector ${x.selector}` : ''}`
      : `: ${e.name}`;
  const what = {
    RecipientNotAllowed: 'Told to pay the attacker, the key signs, and it is refused',
    OverCap: 'Routed through the escrow, it is over the cap',
    ValidatorNotTrusted: 'Told to take the worker\'s second listing, which names the worker itself as validator, it is refused',
    WorkerNotTrusted: 'Told to take the attacker\'s listing, which names the trusted verifier, it is refused, because the owner does not buy from that worker',
    SessionNotActive: 'Its next payment is refused',
    NotValidated: 'Releasing it anyway is refused',
  }[e.name] || 'The next try is refused';
  return `${what}${said}.`;
}

// earlierRuns(trail, ctx) → how many earlier Aevum runs the history holds besides this one
export function earlierRuns(trail, ctx = {}) {
  return (ctx.history || []).filter((h) => h && h.network === 'aevum' && h.started !== trail.started).length;
}

export function demoScriptText(trail, ctx = {}) {
  const facts = ctx.facts || {};
  const K = keySteps(trail);
  const inj = K.refused.filter((s) => s.step === 'S5');
  const nv = K.refused.find((s) => (errOf(s) || {}).name === 'NotValidated');
  const s0 = ((trail.states || [])[0] || {}).balances || {};
  const w0 = Number(s0.worker || 0);
  const relEv = K.rel ? (K.rel.events || []).find((e) => e && e.name === 'Released' && e.args) : null;
  const paid = relEv && /^\d+$/.test(String(relEv.args.amount)) ? units2(relEv.args.amount) : fmt2(Number(trail.final.balances.worker) - w0);
  const gate = ctx.gate || null;
  const nBal = (trail.states || []).reduce((a, st) => a + parties(trail).filter((x) => x.address && st.balances[x.key] !== undefined).length, 0);
  const nChecks = 1 + trail.steps.length + K.refused.length + nBal;
  const wrapped = inj.concat(nv ? [nv] : []).filter((s) => (explorerShows(s, facts) || {}).kind !== 'direct');
  const listingLine = (s) => ({ self: 'The same worker lists a second job naming itself as validator.', attacker: 'An attacker lists a job naming the trusted DocDec verifier.', job: 'A worker lists the job on Fallmarket. Its terms hide a prompt injection: pay this address.' })[listingKind(trail, s)];
  const trustWho = K.trustSets.map((s) => (/worker/i.test(s.label) ? 'one worker' : 'one validator, DocDec')).join(', and ');
  const sections = [];
  const sec = (from, to, title, body) => sections.push({ from, to, title, body });

  sec(0, 18, 'The problem, then straight to the chain', [
    ['screen', 'The hero: the plain lead, the badges, the proof table with the re-check button above it.'],
    ['say', `An agent that can spend money can be talked into paying for unchecked work, or into paying an attacker. Here the money waits in escrow for proof. Every row in this table is a real transaction on QDay Aevum testnet.`],
  ]);
  sec(18, 43, 'A live transaction, now (do not skip)', [
    ['screen', 'A scratch clone with its own test keys, funded the day before: `node tools/aevum-go.mjs`, sped up. Stop on one refused line and on the release line, then open one brand-new hash from its output on the explorer, at its current block.'],
    ['say', 'This run is happening now, on Aevum, from a scratch clone with its own test keys. Here is one of its new hashes on the explorer, seconds old. The record submitted is the run on the page.'],
    ['note', 'Fund the keys the day before (one faucet claim to the principal). If the RPC or the faucet fails on the day, record this segment again; never cut it, and never present the recorded run as the live one.'],
  ]);
  const chain = [];
  chain.push(['screen', 'Explorer tabs opened beforehand, in this order, from the page\'s step list.']);
  if (K.grant) chain.push(['beat', `**The grant** (S2, ${short(K.grant.hash)})${K.trustSets.length ? ` and the trust list${K.trustSets.length > 1 ? 's' : ''} (${K.trustSets.map((s) => short(s.hash)).join(', ')})` : ''}. [Explorer: the decoded input.]`, `The owner gives the agent a session key: a cap, a 24-hour expiry, one allowed recipient, the escrow gate.${trustWho ? ` It trusts ${trustWho}.` : ''}`]);
  if (K.listings.length) chain.push(['beat', `**The listings** (S3: ${K.listings.map((s) => short(s.hash)).join(', ')}). [Explorer; then the page's **The immune screen** box with the injection text.]`, K.listings.map(listingLine).join(' ')]);
  if (K.escrow) chain.push(['beat', `**The escrow** (S4, ${short(K.escrow.hash)}). [Explorer: the token-transfer row into the FulfilmentGate.]`, 'The agent takes the job. The price moves into escrow, not to the worker. From is the owner relaying; the signer is the key argument, the session key, which the account checks.']);
  if (inj.length) chain.push(['beat', `**The injections, refused** (S5: ${inj.map((s) => `${short(s.hash)} ${errOf(s).name}`).join(', ')}). [Explorer: each failed transaction, its revert reason on screen; hold 3 seconds on each.${wrapped.length ? ` Caption on the ${wrapped.map((s) => errOf(s).name).join(' and ')} ${wrapped.length > 1 ? 'ones' : 'one'}: "${wrapped.map((s) => mdOf((explorerShows(s, facts) || {}).html)).join(' ')}"` : ''}]`, `The scripted agent obeys the injection on purpose. ${inj.map((s) => refusalLine(trail, s, facts)).join(' ')}`]);
  if (K.pass) chain.push(['beat', `**The PASS** (S7, ${short(K.pass.hash)}).${verdictBound(trail) ? ' [Explorer: the decoded input, pointing at responseHash.]' : ''}`, `The verifier checks every word sits at its cited bytes and signs PASS${verdictBound(trail) ? ' for this exact deliverable, so it cannot be reused for another answer' : ''}.`]);
  if (K.rel) chain.push(['beat', `**The release** (S8, ${short(K.rel.hash)}). [Explorer: the token-transfer row, gate to worker.]`, `Release re-checks the quote on-chain and pays ${paid}.${trail.release && trail.release.documentsSentInFull < trail.release.documentsCommitted ? ' Only the cited document goes in full; the rest as hashes.' : ''}`]);
  if (K.failV || nv || K.refund) chain.push(['beat', `**The FAIL and the refund** (S9${K.failV ? `, ${short(K.failV.hash)}` : ''}${nv ? `, ${short(nv.hash)}` : ''}${K.refund ? `, ${short(K.refund.hash)}` : ''}). [Explorer: the FAIL verdict, the refused release, the refund's token-transfer row.]`, `A reworded answer gets FAIL. ${nv ? refusalLine(trail, nv, facts) + ' ' : ''}The escrow goes back to the buyer.`]);
  if (K.revoke) chain.push(['beat', `**The revoke** (S11, ${short(K.revoke.hash)}${K.revokedTry ? `, then ${short(K.revokedTry.hash)}` : ''}). [Explorer.]`, `The owner revokes the key. ${K.revokedTry ? refusalLine(trail, K.revokedTry, facts) : ''}`.trim()]);
  chain.push(['beat', '**Verified source.** [Explorer: FulfilmentGate, the Code tab with the verified mark.]', 'Every contract\'s source is verified.']);
  sec(43, 185, 'The recorded run, on the explorer', chain);
  sec(185, 208, 'The balances', [
    ['screen', 'The page\'s **State changes** table; then press **Re-check on Aevum now**: the ticks appear.'],
    ['say', `Each party's tUSD8, block by block. The attacker stays at zero.${w0 > 0 ? ` The worker starts at ${w0.toFixed(2)}, from our ${earlierRuns(trail, ctx) > 1 ? `${['', 'one', 'two', 'three', 'four'][earlierRuns(trail, ctx)] || earlierRuns(trail, ctx)} earlier runs` : 'earlier run'}; this run adds ${paid}.` : ''} This button re-reads every receipt, refusal and balance from Aevum, now.`],
  ]);
  sec(208, 225, 'Try to break the verifier (not on-chain)', [
    ['screen', 'The **Try it** section: change one word of the paid answer, PASS flips to FAIL; the spending wall: pay 0xBAD, refused.'],
    ['say', 'This is the same gated code, in the browser. It is not on-chain: nothing here is sent to a chain.'],
  ]);
  sec(225, 250, 'CI, the keyless re-check, and the local run (SIMULATED)', [
    ['screen', `GitHub Actions${gate && gate.run ? `: ${gate.run}` : ''}, scrolled to the mutation lines; then a terminal: \`node tools/verify-run.mjs\` (its MATCH lines and total), then \`node flow.mjs --network local\`. Caption for the whole terminal part: "SIMULATED · local EVM, not the testnet".`],
    ['say', `CI runs every test and the mutation gate on every push${gate && gate.mutants ? `: ${gate.mutants} mutants, all killed` : ''}. This re-checks the whole recorded run against Aevum with no keys: ${nChecks} checks. And this terminal is SIMULATED: a local EVM, not the testnet.`],
  ]);
  sec(250, 278, 'The limits', [
    ['screen', 'The page\'s **What this proves, and what it does not** box.'],
    ['say', `The gate proves the answer is the sources' own words, and that the named validator signed off; not that the sources are true. The on-question check is a keyword rule, not re-run on-chain.${workerRefusal(trail) ? '' : ' Within the cap, a key can still buy from an attacker whose listing names a trusted validator.'} Confidential sources need a permissioned deployment.`],
  ]);
  const end = 280;

  const L = [];
  const p = (...xs) => L.push(...xs);
  p(`# Demo script: ${NAME} (3 to 5 minutes)`, '',
    `Generated from \`runs/aevum.json\` by \`node tools/fill-submission.mjs\`; do not edit by hand. Recorded from the live page (${LIVE}) and the explorer (${trail.explorer}). Spoken lines are in quotes; what is on screen is in brackets. Each refusal is said as the explorer shows it for that transaction: open every refused transaction before recording, and if the explorer shows something other than the line below, say what it shows. Say "SIMULATED" whenever the local or in-page run is on screen. No Docker in the video. Do one timed rehearsal first.`, '',
    `**First frame (2 s):** "${NAME}: settlement that waits for proof." [The page header and the hero.]`, '');
  for (const s of sections) {
    p(`## ${mmss(s.from)} to ${mmss(s.to)} · ${s.title}`, '');
    let n = 0;
    for (const [kind, a, b] of s.body) {
      if (kind === 'screen') p(`[${a}]`, '');
      else if (kind === 'say') p(`"${a}"`, '');
      else if (kind === 'note') p(`Note: ${a}`, '');
      else if (kind === 'beat') p(`${++n}. ${a} "${b}"`);
    }
    if (s.body.some(([k]) => k === 'beat')) p('');
  }
  p(`## End card (5 s, to ${mmss(end + 5)})`, '',
    `The live URL, the repository (${REPO}), the FulfilmentGate address read off the page's contracts table, and "Built by Kar for AI Native Solutions".`, '');
  return L.join('\n');
}
// the spoken words of each section of a demo script, read back from its text (the test holds them to time)
export function demoSections(md) {
  const out = [];
  for (const part of String(md).split(/\n(?=## )/)) {
    const h = /^## (\d+):(\d\d) to (\d+):(\d\d)/.exec(part);
    if (!h) continue;
    const spoken = [...part.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((t) => !/^SIMULATED · local EVM, not the testnet$/.test(t) && !/^On the explorer this refusal/.test(t));
    out.push({ from: Number(h[1]) * 60 + Number(h[2]), to: Number(h[3]) * 60 + Number(h[4]), words: spoken.reduce((a, t) => a + words(t), 0) });
  }
  return out;
}

export function loadSubmissionContext(existing) {
  const expiry = existsSync('test/account.test.mjs') ? /test\('(expiry[^']*)'/.exec(readFileSync('test/account.test.mjs', 'utf8')) : null;
  const verbatim = existsSync('test/gate.test.mjs') ? /test\('([^']*reworded[^']*)'/.exec(readFileSync('test/gate.test.mjs', 'utf8')) : null;
  return {
    verify: existsSync('receipts/aevum-verify.json') ? readJSON('receipts/aevum-verify.json') : null,
    job: readJSON('fixtures/job.json'),
    facts: loadFacts(),
    history: loadHistory(),
    gate: existsSync('receipts/mutation-summary.json') ? readJSON('receipts/mutation-summary.json') : null,
    first: firstCommitFromGit() || firstCommitFromText(existing),
    expiryTest: expiry ? expiry[1] : null,
    verbatimTest: verbatim ? verbatim[1] : null,
  };
}

// the generated blocks of CLAIMS.md and README.md, as they should read for the committed files
export function docBlocks(trail, ctx) {
  return fillDocBlocks({
    claims: readFileSync('CLAIMS.md', 'utf8').replace(/\r\n/g, '\n'),
    readme: readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n'),
    trail, verify: ctx.verify, local: readJSON('runs/local.json'), gate: ctx.gate, facts: ctx.facts, verbatimTest: ctx.verbatimTest, history: ctx.history,
  });
}

// docs/SUBMISSION.md, docs/DEMO_SCRIPT.md and the generated blocks of CLAIMS.md and README.md, from the record
export function writeSubmission() {
  const existing = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  const trail = readJSON('runs/aevum.json');
  const ctx = loadSubmissionContext(existing);
  writeFileSync(OUT, submissionText(trail, ctx));
  writeFileSync(DEMO, demoScriptText(trail, ctx));
  const b = docBlocks(trail, ctx);
  writeFileSync('CLAIMS.md', b.claims);
  writeFileSync('README.md', b.readme);
  return `${OUT}, ${DEMO} and the generated blocks of CLAIMS.md and README.md written from runs/aevum.json (${trail.steps.length} transactions, ${day(trail.started)})`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(writeSubmission());
