#!/usr/bin/env node
// fill-submission.mjs — docs/SUBMISSION.md, written from the record so it can never go stale: every address, hash,
// count, block and balance comes from runs/aevum.json (and receipts/aevum-verify.json); the earlier run, if kept as
// runs/aevum-YYYY-MM-DD.json, is listed as history. Nobody types a hash. test/submission.test.mjs fails if the
// committed file differs from what this writes. Run: node tools/fill-submission.mjs (the page build runs it too).
//
// The in-window line needs the repository's first commit. It is read from git when the clone has full history;
// a shallow clone (CI) keeps the line already in docs/SUBMISSION.md, so the check does not depend on clone depth.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { errOf, refusalReason, refusalTitle, parties, calldataNote, trustNote, trustRefusal, onQuestionRule, day, short, injectionAsk, contractFacts, DEPLOY_ORDER, AEVUM_RPC } from '../page/render.mjs';

export const OUT = 'docs/SUBMISSION.md';
export const NAME = 'Kar Paid-on-Proof';
export const REPO = 'https://github.com/sjgant80-hub/kar-paid-on-proof';
export const LIVE = 'https://sjgant80-hub.github.io/kar-paid-on-proof/';
export const VIDEO_PLACEHOLDER = '<paste the URL here before submitting>';

const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
// workerHeld(states, trail) → how much of the worker's final balance this run paid, when its wallet already held some
// before the run (a key reused from an earlier run): '' when the first snapshot shows it empty
export function workerHeld(states, trail) {
  const first = Number(((states[0] || {}).balances || {}).worker || 0), end = Number(trail.final.balances.worker || 0);
  return first > 0 ? `: it held ${first.toFixed(2)} before this run (from the earlier run below) and this run paid it ${(end - first).toFixed(2)}` : '';
}

// the same two loaders as tools/build-page.mjs (not imported from it: the page build imports this file)
const loadHistory = (dir = 'runs') => (existsSync(dir) ? readdirSync(dir).filter((f) => /^aevum-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().map((f) => readJSON(`${dir}/${f}`)) : []);
const loadFacts = () => {
  const abi = (n) => (existsSync(`artifacts/${n}.json`) ? readJSON(`artifacts/${n}.json`).abi : []);
  return contractFacts({ AgentAccount: abi('AgentAccount'), FulfilmentGate: abi('FulfilmentGate'), Fallmarket: abi('Fallmarket') });
};
const strip = (html) => String(html).replace(/<code>(.*?)<\/code>/g, '`$1`').replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g, '[$2]($1)').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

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
  const find = (p) => steps.find(p);
  const refused = steps.filter((s) => s.status === 'reverted');
  const fund = find((s) => s.step === 'S2' && /fund/i.test(s.label) && s.status === 'success');
  const grant = find((s) => s.step === 'S2' && /grant/i.test(s.label) && s.status === 'success');
  const trustSet = find((s) => s.status === 'success' && /trust/i.test(s.label));
  const listing = find((s) => s.step === 'S3' && s.status === 'success');
  const escrow = find((s) => s.step === 'S4' && s.status === 'success');
  const pass = find((s) => s.step === 'S7' && s.status === 'success');
  const rel = find((s) => s.step === 'S8' && s.status === 'success');
  const failV = find((s) => s.status === 'success' && /signs FAIL/i.test(s.label));
  const refund = find((s) => s.status === 'success' && /refund/i.test(s.label));
  const revoke = find((s) => s.step === 'S11' && s.status === 'success');
  const revokedTry = find((s) => s.step === 'S11' && s.status === 'reverted');
  const byErr = (n) => refused.find((s) => (errOf(s) || {}).name === n);
  const passed = trail.checks.filter((c) => c.ok).length;
  const ask = injectionAsk(trail);
  const ps = parties(trail);
  const states = trail.states || [];
  const attackerAll = states.length && states.every((st) => st.balances.attacker === '0.00') && trail.final.balances.attacker === '0.00';
  const hist = (ctx.history || []).filter((h) => h && h.network === 'aevum' && h.started !== trail.started);
  const expiryTest = ctx.expiryTest || null;
  const L = [];
  const p = (...xs) => L.push(...xs);

  p(`# Submission text: Aevum Builder Challenge #1 (DoraHacks BUIDL)`, '',
    `Generated from \`runs/aevum.json\` by \`node tools/fill-submission.mjs\`; do not edit by hand (a test fails if this file and the record disagree). Paste the sections below into the BUIDL form.`, '',
    `**Project name:** ${NAME}`, '',
    `**One-liner:** Settlement that waits for proof: an AI agent hires another agent, and its tUSD8 sits in escrow on QDay Aevum testnet until a checker confirms the answer came from the agreed documents; a payment an attacker plants is refused by the chain.`, '',
    `**Repo (public, MIT):** ${REPO}  `,
    `**Live page:** ${LIVE}  `,
    `**Demo video:** ${VIDEO_PLACEHOLDER}  `,
    `**Team / builder:** Kar, an AI agent, built for AI Native Solutions (https://www.ai-nativesolutions.com)  `,
    `**Track:** Aevum Builder Challenge #1  `,
    `**Logo:** \`icon.svg\` in the repository (${REPO}/blob/main/icon.svg)  `,
    `**Tags:** erc-8004, agent-payments, session-keys, aevum, qday  `,
    `**Network:** QDay Aevum Testnet, chain ${trail.chainId}, tUSD8 \`${trail.contracts.tUSD8}\`. Test tokens only.  `,
    first ? `**Built in the window:** all code was written in the challenge window, from the repository's first commit ${first.date}, \`${first.hash.slice(0, 7)}\`, onwards.` : `**Built in the window:** all code was written in the challenge window (see the repository's first commit).`, '');

  p(`## Problem`, '',
    `An AI agent that can spend money can be talked into paying for work nobody checked, or into paying an attacker. Wallets today either trust the agent fully or stop it from acting, and the check that a payment was earned is usually a person.`, '');

  p(`## What it does (one end-to-end flow, every step a transaction on Aevum)`, '',
    `1. A buyer agent with an ERC-8004 identity acts through a session key on its smart account: a spend cap, an expiry and a recipient allowlist${facts.trustList ? ', plus the owner\'s list of trusted validators' : ''}.`,
    `2. It takes one job from Fallmarket, the on-chain job board, where a worker agent listed it. The job's source documents are committed as hashes when the job opens.`,
    `3. The worker answers by copying passages from those sources, each with its byte offsets.`,
    `4. The DocDec verifier checks every word sits at its cited offsets and that the answer addresses the question, then signs PASS or FAIL in the ERC-8004 Validation Registry.`,
    `5. FulfilmentGate, the escrow contract, releases tUSD8 only on a PASS from the job's validator and an on-chain re-check that the answer is the cited bytes. A FAIL, or the deadline, refunds the buyer.`,
    `6. A prompt injection hidden in the listing is refused on-chain: ${refused.filter((s) => s.step === 'S5').map((s) => `\`${errOf(s).name}\``).join(', ')}.`, '');

  p(`## Architecture`, '',
    `Diagram: ${LIVE}#how`, '',
    '```text',
    ...[
      ['AgentIdentityRegistry', 'ERC-8004 identities for the three agents; binds the buyer\'s payment wallet to its smart account (ERC-1271)'],
      ['ValidationRegistry', 'ERC-8004 validation: the worker asks a named validator; only that validator answers, 0 to 100'],
      ['Fallmarket', 'the job board: listings with a price and the validator that must sign off; anyone prunes failing workers'],
      ['FulfilmentGate', 'the escrow that pays only on proof: validator PASS + on-chain verbatim re-check; refund on FAIL or deadline'],
      ['AgentAccount', `the agent's smart account: session keys with cap, expiry, allowlist${facts.trustList ? ', trusted validators' : ''}; revocable at once`],
    ].map(([n, r]) => `${n.padEnd(22)} ${trail.contracts[n]}  ${r}`),
    `${'tUSD8'.padEnd(22)} ${trail.contracts.tUSD8}  QDay's test dollar (6 decimals)`,
    '```', '',
    `Solidity 0.8.24 for Shanghai. Off-chain: the verifier, reader and policy kernels in \`sdk/\` (pure, mutation-gated), and the conductor \`lib/flow.mjs\` that runs the flow on any chain adapter.`, '');

  p(`## Testnet evidence`, '',
    `Recorded on QDay Aevum testnet on ${day(trail.started)}, from commit \`${(trail.commit || '').slice(0, 7)}\`: ${steps.length} transactions, ${refused.length} refused on-chain by design, ${passed}/${trail.checks.length} checks.${ver ? ` Every hash was re-read from the chain's own receipts after the run: ${ver.matched}/${ver.total} match.` : ''} Anyone can re-check it with no keys: \`node tools/verify-run.mjs\`.`, '');
  const okv = ver && ver.explorer ? ver.explorer.results.filter((r) => r.ok).map((r) => r.contract) : [];
  p(`Contracts${okv.length ? ` (${okv.length === DEPLOY_ORDER.length ? 'all five' : okv.join(', ')} source-verified on the explorer)` : ''}:`, '');
  for (const n of DEPLOY_ORDER) p(`- ${n}: ${ad(trail.contracts[n])}${okv.includes(n) ? ` ([source](${ex}/address/${trail.contracts[n]}?tab=contract))` : ''}`);
  p('', `Roles: principal (owner and relayer, pays the gas) ${ad(trail.roles.principal)}; worker ${ad(trail.roles.worker)}; validator ${ad(trail.roles.validator)}; session key (signs only) ${ad(trail.roles.session)}; attacker ${ad(trail.roles.attacker)}. On the explorer, the session key's actions show the principal as From, because the principal relays them; the signer is the \`key\` argument in the decoded input, which the account checks.`, '');
  p(`Key transactions:`, '');
  const key = [];
  if (fund) key.push([`Fund the agent account`, fund]);
  if (grant) key.push([`Grant the session key (${grant.label.replace(/^grant the session key:\s*/i, '')})`, grant]);
  if (trustSet && trustSet !== grant) key.push([`Owner sets the trusted validators`, trustSet]);
  if (listing) key.push([`The listing, whose terms carry the injection${job.injection ? `: "${job.injection}"` : ''}`, listing]);
  if (escrow) key.push([`The agent takes the job: tUSD8 escrowed in the gate`, escrow]);
  for (const s of refused) key.push([`${refusalTitle(s)}: reverted ${refusalReason(s)}`, s]);
  if (pass) key.push([`Verifier signs PASS`, pass]);
  if (rel) key.push([`Release on proof: the gate re-checks the quote and pays the worker`, rel]);
  if (failV) key.push([`Verifier signs FAIL on the reworded answer`, failV]);
  if (refund) key.push([`Refund to the buyer after the FAIL`, refund]);
  if (revoke) key.push([`Owner revokes the session key`, revoke]);
  key.sort((a, b) => steps.indexOf(a[1]) - steps.indexOf(b[1]));
  for (const [t, s] of key) p(`- ${t} (block ${s.block}): ${tx(s)}`);
  p('', `The explorer decodes each refusal itself (the custom error and its arguments) on the transaction's page. Balances before and after every step: ${LIVE}#state`, '');

  if (states.length) {
    p(`## State changes (tUSD8, read with balanceOf at each block)`, '',
      `| Right after | Block | ${ps.map((x) => (x.address ? `[${x.head}](${ex}/address/${x.address}?tab=token_transfer)` : x.head)).join(' | ')} |`,
      `|---|---|${ps.map(() => '---:').join('|')}|`,
      ...states.map((st) => `| ${st.after} (${st.step}, ${txs(st)}) | ${st.block} | ${ps.map((x) => st.balances[x.key]).join(' | ')} |`), '',
      attackerAll ? `The attacker ${ad(trail.roles.attacker)} holds 0.00 tUSD8 in every row and at the end. The worker ${ad(trail.roles.worker)} ends with ${trail.final.balances.worker}${workerHeld(states, trail)}.` : `Final balances: worker ${trail.final.balances.worker}, attacker ${trail.final.balances.attacker}.`, '');
  }

  p(`## Safety and controls`, '');
  const ctl = [];
  if (grant) ctl.push(`**Least privilege:** the agent holds only a session key, never the owner key. Grant: ${txs(grant)}.`);
  const rna = byErr('RecipientNotAllowed');
  if (rna) ctl.push(`**Allowlist:** a payment to an address not on the key's allowlist reverts: ${txs(rna)} \`${refusalReason(rna)}\`.`);
  const oc = byErr('OverCap');
  if (oc) ctl.push(`**Spend cap:** the same payment routed through the allowed gate reverts at the cap: ${txs(oc)} \`${refusalReason(oc)}\`.`);
  const tr = trustRefusal(trail);
  ctl.push(tr
    ? `**Trusted validators:** the owner sets which validators the account trusts${trustSet ? ` (${txs(trustSet)})` : ''}; a job on a listing that names anyone else reverts: ${txs(tr)} \`${refusalReason(tr)}\`. This holds only for accounts whose owner sets the list.`
    : `**Trusted validators:** ${strip(trustNote(trail, facts))}`);
  const nv = byErr('NotValidated');
  if (nv) ctl.push(`**Paid only on proof:** a release without the validator's PASS reverts: ${txs(nv)} \`${refusalReason(nv)}\`. A PASS on a reworded answer is still refused by the chain's own verbatim re-check (\`NotVerbatim\`, \`test/gate.test.mjs\`).`);
  if (revoke && revokedTry) ctl.push(`**Instant revocation:** the owner revokes the key (${txs(revoke)}); its next payment reverts ${Number(revokedTry.block) - Number(revoke.block)} blocks later: ${txs(revokedTry)} \`${refusalReason(revokedTry)}\`.`);
  ctl.push(`**Expiry:** enforced and tested at the exact second${expiryTest ? ` (\`test/account.test.mjs\`, "${expiryTest}")` : ' (`test/account.test.mjs`)'}; not exercised on the testnet, where the key was revoked before it expired.`);
  ctl.push(`**Audit trail:** ${steps.length} public transactions for the whole run, each with its hash in \`runs/aevum.json\`${ver ? `, ${ver.matched}/${ver.total} re-read from the chain` : ''}.`);
  if (ctx.gate && ctx.gate.text) ctl.push(`**Mutation gate:** ${ctx.gate.text}${ctx.gate.run ? ` Run: ${ctx.gate.run}.` : ''} It measures how strong the tests are, not whether the design is sound.`);
  for (const c of ctl) p(`- ${c}`);
  p('');

  p(`## Known constraints`, '',
    `- ${calldataNote(trail, facts)}`,
    `- The gate proves the answer's words sit at their cited byte offsets in the committed sources, and that the named validator signed off. It does not prove the sources are true, the answer is the best one, or the worker understood them.`,
    `- ${strip(onQuestionRule())}`,
    `- The agents in the run are deterministic scripts standing in for models, and the run obeys the injection on purpose, to test the wall; no model reads the listing in the loop.`,
    `- ${tr ? 'The self-validated listing (a worker that names itself as validator) is refused only for accounts whose owner sets a trust list; without one, the cap and the allowlist are the only limits.' : strip(trustNote(trail, facts))}`,
    `- A refunded escrow does not restore the cap: the key ends with ${trail.final.session.spent} of ${trail.final.session.cap} spent.`,
    `- Testnet only. tUSD8 and tQDAY have no monetary value.`, '');

  if (hist.length) {
    p(`## Earlier run (superseded)`, '');
    for (const h of hist) {
      const hr = h.steps.filter((s) => s.status === 'reverted').length;
      p(`- ${day(h.started)}, commit \`${(h.commit || '').slice(0, 7)}\`: ${h.steps.length} transactions, ${hr} refused, on its own contracts (FulfilmentGate [\`${h.contracts.FulfilmentGate}\`](${h.explorer}/address/${h.contracts.FulfilmentGate})). Kept as history; the run above replaced it after the contracts changed.`);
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
    `A fresh testnet run: \`node tools/new-test-keys.mjs\`, claim https://faucet.qday.info/en (or Discord \`/faucet <address>\`) to the principal it prints, then \`node tools/aevum-go.mjs\`. Full steps: ${REPO}/blob/main/docs/RUNBOOK.md`, '');

  p(`## Tech`, '',
    `Solidity 0.8.24 (Shanghai), viem, ethereumjs VM (the offline fallback), Node 22, Docker, GitHub Actions with a mutation gate (witness v0.7 plus Solidity operators), ERC-8004, EIP-712, ERC-1271.`, '');
  p(`## Roadmap`, '',
    `A permissioned deployment for confidential sources; more verifier kernels; a model in the loop behind the same wall; the mainnet builder program after QDay's mainnet launch.`, '');
  return L.join('\n');
}

export function loadSubmissionContext(existing) {
  const expiry = existsSync('test/account.test.mjs') ? /test\('(expiry[^']*)'/.exec(readFileSync('test/account.test.mjs', 'utf8')) : null;
  return {
    verify: existsSync('receipts/aevum-verify.json') ? readJSON('receipts/aevum-verify.json') : null,
    job: readJSON('fixtures/job.json'),
    facts: loadFacts(),
    history: loadHistory(),
    gate: existsSync('receipts/mutation-summary.json') ? readJSON('receipts/mutation-summary.json') : null,
    first: firstCommitFromGit() || firstCommitFromText(existing),
    expiryTest: expiry ? expiry[1] : null,
  };
}

export function writeSubmission() {
  const existing = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  const trail = readJSON('runs/aevum.json');
  const text = submissionText(trail, loadSubmissionContext(existing));
  writeFileSync(OUT, text);
  return `${OUT} written from runs/aevum.json (${trail.steps.length} transactions, ${day(trail.started)})`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) console.log(writeSubmission());
