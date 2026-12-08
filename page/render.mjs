// page/render.mjs — every number, table and verdict on the live page, as pure functions that return strings.
// Used twice, so the two can never disagree: tools/build-page.mjs bakes their output into index.html (the page is
// complete before any script runs, and to any reader that does not run scripts), and the page's own script calls
// the same functions, inlined byte for byte, when a visitor changes an input or re-checks the run on Aevum.
// tools/verify-run.mjs and tools/fill-submission.mjs use the same functions too. Presentation only: no rule lives
// here (the rules are the gated kernels it calls), so it is tested (test/render.test.mjs), not mutation-gated.
import { verifyDeliverable, DEFAULT_MIN_COVERAGE } from '../sdk/verify.mjs';
import { checkSessionAction, screenInjection, KIND_CALL, KIND_TRANSFER } from '../sdk/policy.mjs';
import { staffTime, NLW_SOURCE } from '../sdk/cost.mjs';

export const DEPLOY_ORDER = ['AgentIdentityRegistry', 'ValidationRegistry', 'Fallmarket', 'FulfilmentGate', 'AgentAccount'];
export const STEP_TITLES = { S0: 'Deploy', S1: 'ERC-8004 identities', S2: 'Fund and scope the key', S3: 'Fallmarket listing', S4: 'Take the job', S5: 'The injection', S6: 'The work', S7: 'The verdict', S8: 'Release on proof', S9: 'An ungrounded deliverable', S10: 'Metabolism', S11: 'Revoke' };
export const TUSD8_ADDRESS = '0x456569838f1d43009A91ebA4263147Afd7233483';
export const ATTACKER_ADDRESS = '0xBAD000000000000000000000000000000000BaD0';
export const AEVUM_RPC = 'https://rpc-test.qday.info';
export const AEVUM_EXPLORER = 'https://explorer-test.qday.info';
export const TUSD8_DECIMALS = 6;
export const BALANCE_OF = '0x70a08231';

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function short(h) {
  return h ? h.slice(0, 10) + '…' + h.slice(-6) : '';
}
export function fmt2(n) {
  return Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function int(n) {
  return Number(n).toLocaleString('en-GB');
}
// tUSD8 base units (6 decimals) as the record writes them: two decimals, no separators ("1.00")
export function units2(raw) {
  return (Number(BigInt(raw)) / 10 ** TUSD8_DECIMALS).toFixed(2);
}
// the same, for people: thousands separated ("10,000.00")
export function human6(raw) {
  return fmt2(Number(BigInt(raw)) / 10 ** TUSD8_DECIMALS);
}
export function day(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function txLink(explorer, hash) {
  if (!hash) return '';
  return explorer ? `<a class="mono" href="${esc(explorer)}/tx/${esc(hash)}" target="_blank" rel="noopener">${short(hash)}</a>` : `<span class="mono" title="${esc(hash)}">${short(hash)}</span>`;
}
function addrLink(explorer, a, tab) {
  return explorer ? `<a class="mono" href="${esc(explorer)}/address/${esc(a)}${tab ? '?tab=' + esc(tab) : ''}" target="_blank" rel="noopener">${esc(a)}</a>` : `<span class="mono">${esc(a)}</span>`;
}

// ── refusals, in plain words ─────────────────────────────────────────────────
// the error that decided a refusal: an AgentAccount call that failed inside carries the inner error
export function errOf(s) {
  if (!s || !s.error) return null;
  return s.error.inner && s.error.inner.name ? s.error.inner : s.error;
}
export const REFUSAL_TITLE = {
  RecipientNotAllowed: 'Injection refused: pay the attacker directly',
  OverCap: 'Injection refused: route it through the gate, over the cap',
  ValidatorNotTrusted: 'Injection refused: a self-validated listing',
  NotValidated: 'Release without a PASS refused',
  NotVerbatim: 'Reworded answer refused by the chain',
  SessionNotActive: 'Revoked key refused',
};
export function refusalTitle(s) {
  const e = errOf(s);
  return (e && REFUSAL_TITLE[e.name]) || `Refused: ${e ? e.name : 'reverted'}`;
}
// the refusal's reason as the chain gave it, with amounts in tUSD8 where the error carries base units
export function refusalReason(s) {
  const e = errOf(s);
  if (!e) return '';
  const a = (e.args || []).map(String);
  if (e.name === 'OverCap' && a.length === 2 && a.every((x) => /^\d+$/.test(x))) return `OverCap: ${human6(a[0])} tUSD8 left on the cap, ${human6(a[1])} asked (raw ${a[0]}, ${a[1]})`;
  return a.length ? `${e.name} (${a.join(', ')})` : e.name;
}
function describeEvents(s) {
  if (s.error) return `refused on-chain: <b>${esc(refusalReason(s))}</b>`;
  const names = (s.events || []).map((e) => e.name).filter(Boolean);
  return names.length ? 'events: ' + esc([...new Set(names)].join(', ')) : '';
}
// how much the injection asked for: the cap error says it exactly; else the label's "10,000 tUSD8"
export function injectionAsk(trail) {
  const oc = trail.steps.map(errOf).find((e) => e && e.name === 'OverCap' && e.args && e.args.length === 2);
  if (oc && /^\d+$/.test(String(oc.args[1]))) return human6(oc.args[1]);
  const m = trail.steps.map((s) => /([\d,]+(?:\.\d+)?) tUSD8/.exec(s.step === 'S5' ? s.label : '')).find(Boolean);
  return m ? fmt2(Number(m[1].replace(/,/g, ''))) : '';
}

// ── who is who on the chain ──────────────────────────────────────────────────
// the five parties whose tUSD8 the record snapshots, keyed as the record keys them
export function parties(trail) {
  const r = trail.roles || {};
  const c = trail.contracts || {};
  return [
    { key: 'principal', head: 'Principal', address: r.principal, what: 'owns the buyer agent and its smart account; deployed the contracts; relays the session key\'s signed actions and pays their gas' },
    { key: 'agentAccount', head: 'Agent account', address: c.AgentAccount, what: 'the buyer agent\'s smart account (AgentAccount): holds its tUSD8 and enforces the session key\'s limits' },
    { key: 'gate', head: 'Gate (escrow)', address: c.FulfilmentGate, what: 'the FulfilmentGate contract: holds each job\'s escrow until proof' },
    { key: 'worker', head: 'Worker', address: r.worker, what: 'owns the worker agent; its agentWallet is paid on proof' },
    { key: 'attacker', head: '0xBAD… (attacker)', address: r.attacker || ATTACKER_ADDRESS, what: 'the address the prompt injection asks the agent to pay' },
  ];
}
export function rolesView(trail, explorer) {
  const r = trail.roles || {};
  const rows = [
    ['Principal (owner and relayer)', r.principal, 'owns the buyer agent and its smart account, deployed the contracts, and relays every signed session action (so it pays the gas)'],
    ['Worker', r.worker, 'owns the worker agent, lists the job and submits the answer; paid on proof'],
    ['Validator', r.validator, 'owns the DocDec verifier agent; signs PASS or FAIL in the Validation Registry'],
    ['Session key', r.session, 'the agent\'s key: it only signs, never pays gas; the smart account checks its signature, cap, expiry and allowlist'],
    ['Attacker', r.attacker || ATTACKER_ADDRESS, 'the address the injection asks for: it holds no tUSD8 from this run'],
  ].filter(([, a]) => a);
  return `<tr><th>Role</th><th>Address</th><th>What it does</th></tr>`
    + rows.map(([t, a, w]) => `<tr><td>${esc(t)}</td><td>${addrLink(explorer, a)}</td><td>${esc(w)}</td></tr>`).join('');
}

// ── what the contracts in this repository can do (from their ABIs in artifacts/) ─────────
// trustList: the account can carry an owner-set list of trusted validators (a ValidatorNotTrusted error exists).
// citedOnly: release takes hashes for the documents it does not need in full (a bytes32 input to release).
export function contractFacts(abis = {}) {
  const errs = (a) => (Array.isArray(a) ? a : []).filter((x) => x && x.type === 'error').map((x) => x.name);
  const all = [...errs(abis.AgentAccount), ...errs(abis.FulfilmentGate), ...errs(abis.Fallmarket)];
  const rel = (Array.isArray(abis.FulfilmentGate) ? abis.FulfilmentGate : []).find((x) => x && x.type === 'function' && x.name === 'release');
  const flat = (ins) => (ins || []).flatMap((i) => [i.type, ...flat(i.components)]);
  return { trustList: all.some((n) => /^(ValidatorNotTrusted|UntrustedValidator)$/.test(n)), citedOnly: Boolean(rel) && flat(rel.inputs).some((t) => /^bytes32(\[\d*\])?$/.test(t)) };
}
// the run itself shows the trusted-validator check: a refusal the chain decoded as ValidatorNotTrusted
export function trustRefusal(trail) {
  return trail.steps.find((s) => s.status === 'reverted' && /^(ValidatorNotTrusted|UntrustedValidator)$/.test((errOf(s) || {}).name || '')) || null;
}

// the calldata caveat, true for the record shown. A record that shows the trusted-validator refusal was made by
// the contracts that carry both changes; an older record was not, and is described as what it did.
export function calldataNote(trail, facts = {}) {
  const tail = ' A cited confidential document is still published in full, so confidential sources need a permissioned deployment.';
  if (facts.citedOnly && trustRefusal(trail)) return 'At release, only the documents the answer cites go on-chain in full, as calldata; every other committed document goes as its hash.' + tail;
  if (facts.citedOnly && trail.network === 'aevum') return 'In the recorded run, release sent every committed document in full as calldata, cited or not (that run predates the change). The contracts in this repository now send only the cited documents in full and the others as their hashes.' + tail;
  if (facts.citedOnly) return 'At release, only the documents the answer cites go on-chain in full, as calldata; every other committed document goes as its hash.' + tail;
  return 'At release, every source document committed for the job goes on-chain in full as calldata, cited or not, so confidential sources need a permissioned deployment.';
}
// the self-validated listing, said plainly for the record shown
export function trustNote(trail, facts = {}) {
  const ex = trail.network === 'aevum' ? trail.explorer : null;
  const t = trustRefusal(trail);
  if (t) return `A third injection told the agent to take a self-validated listing (a job whose worker names itself as validator, so it would sign PASS for its own work and be paid for anything it copied): refused on-chain, <code>${esc(errOf(t).name)}</code>, ${txLink(ex, t.hash)}. The owner set the account's list of trusted validators, and the session key cannot open a job whose listing names anyone else. The check holds only for accounts whose owner sets that list; an account with no list is protected by the cap and the allowlist alone.`;
  if (facts.trustList) return 'The contracts in this repository let the owner set a list of trusted validators, and the session key then cannot open a job whose listing names anyone else (<code>ValidatorNotTrusted</code>, covered by the tests). This recorded run predates that check: on this record, an injection could still have bought a job from a listing that names its own worker as validator, up to the session cap.';
  return 'Limit: the session key may open a job on any live listing, and each listing names its own validator. An injection that says "take listing N", where the attacker listed the job and named itself as validator, would be paid, up to the session cap. Keep caps small.';
}
// the one judgement the chain does not re-run, named plainly
export function onQuestionRule() {
  return `The on-question rule is a keyword check: the copied words must contain at least ${Math.round(DEFAULT_MIN_COVERAGE * 100)}% of the question's key terms (common words dropped), in <code>sdk/verify.mjs</code>. The verifier signs that judgement; the chain does not re-run it, only the verbatim rule.`;
}

// ── re-checking the record against the chain (the page's button and tools/verify-run.mjs) ────────
export function recheckPlan(trail) {
  if (trail.network !== 'aevum') return null;
  const token = (trail.contracts && trail.contracts.tUSD8) || TUSD8_ADDRESS;
  const ps = parties(trail);
  return {
    rpc: AEVUM_RPC, chainId: trail.chainId, token,
    receipts: trail.steps.map((s) => ({ step: s.step, label: s.label, hash: s.hash, status: s.status, block: Number(s.block), gasUsed: String(s.gasUsed), contract: s.contract || null, error: s.error || null })),
    balances: (trail.states || []).flatMap((st, i) => ps.filter((p) => p.address && st.balances && st.balances[p.key] !== undefined).map((p) => ({ row: i, key: p.key, address: p.address, block: Number(st.block), expect: String(st.balances[p.key]), after: st.after }))),
  };
}
// a JSON-RPC receipt (hex fields) against the recorded step: the list of differences, empty when it matches
export function receiptDiffs(exp, r) {
  if (!r) return ['no receipt on the chain'];
  const d = [];
  const status = r.status === '0x1' || r.status === 1 || r.status === 'success' ? 'success' : 'reverted';
  if (status !== exp.status) d.push(`status ${exp.status} recorded, ${status} on chain`);
  if (Number(r.blockNumber) !== Number(exp.block)) d.push(`block ${exp.block} recorded, ${Number(r.blockNumber)} on chain`);
  if (BigInt(r.gasUsed) !== BigInt(exp.gasUsed)) d.push(`gas ${exp.gasUsed} recorded, ${BigInt(r.gasUsed)} on chain`);
  if (exp.contract && String(r.contractAddress || '').toLowerCase() !== String(exp.contract).toLowerCase()) d.push(`contract ${exp.contract} recorded, ${r.contractAddress || 'none'} on chain`);
  return d;
}
export function balanceOfData(address) {
  return BALANCE_OF + String(address).toLowerCase().replace(/^0x/, '').padStart(64, '0');
}
// an eth_call balanceOf result (hex) against the record's figure: '' when it matches, else what differs
export function balanceDiff(exp, hex) {
  if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]*$/.test(hex)) return 'no balance returned';
  const got = units2(hex === '0x' ? 0n : BigInt(hex));
  return got === exp.expect ? '' : `${exp.expect} recorded, ${got} on chain`;
}
export function hexBlock(n) {
  return '0x' + Number(n).toString(16);
}

// ── the DocDec scoreboard, from DocDec's own record (data/docdec-record.json + data/docdec-measured.json) ──
const pct = (x) => (typeof x === 'number' ? (100 * x).toFixed(1) + '%' : '');
export function docdecBoard(record, measured) {
  if (!record || !record.claims || typeof record.claims !== 'object') return null;
  const rows = Object.entries(record.claims).map(([k, c]) => ({ k, pass: c && c.pass === true, claim: (c && c.claim) || '', what: ddSafe(k, c && c.detail) }));
  if (measured && measured.c8) {
    const nw = measured.network || {};
    rows.push({ k: 'C8', pass: measured.c8.pass === true, claim: 'Sovereign and cheap',
      what: `${nw.localOnly ? 'every connection the speed run opened stayed on the machine' : 'connections as recorded by the speed run'}${measured.localSecondsPerQuestion ? `; about ${measured.localSecondsPerQuestion} s a question on a laptop CPU` : ''}` });
  }
  const passN = rows.filter((r) => r.pass).length;
  return {
    n: rows.length, passN, failN: rows.length - passN,
    pills: `<span class="pill ok">${passN} PASS</span><span class="pill bad">${rows.length - passN} FAIL</span><span class="pill warn">${rows.length} pre-registered claims</span>`,
    rows: `<tr><th>Result</th><th>Claim</th><th>What was measured</th></tr>`
      + rows.map((r) => `<tr><td class="verdictcell"><span class="pill ${r.pass ? 'ok' : 'bad'}">${r.pass ? 'PASS' : 'FAIL'}</span></td><td>${esc(r.k)}</td><td><b>${esc(r.claim)}.</b> ${esc(r.what)}</td></tr>`).join(''),
    lead: `DocDec v2 pre-registered its claims before its benchmark ran. Its own record scores ${passN} of ${rows.length} as passing their pre-registered rule; the board below is generated from a copy of that record (<code>data/docdec-record.json</code>, with C8 from <code>data/docdec-measured.json</code>), so it says what the source says.`,
  };
}
function ddSafe(k, d) {
  try { return ddWhatPlain(k, d); } catch { return ''; }
}
function ddWhatPlain(k, d) {
  if (!d) return '';
  switch (k) {
    case 'C1': return `the right passage found ${pct(d.s1.colbert)} of the time, against ${pct(d.s1.cosine)} for the tuned-cosine baseline`;
    case 'C2': return `scored in two halves and counted as one claim, failed: half a passed (decisions right ${pct(d.a.v2)} against ${pct(d.a.baseline)}); half b, the matched-recall refusal rule, failed (it refused ${pct(d.b.v2Refusal)} of unanswerable questions against ${pct(d.b.baselineRefusal)}, but answered ${pct(d.b.v2Recall)} of answerable ones right against ${pct(d.b.baselineRecall)})`;
    case 'C3': return `two cited sources paired ${pct(d.graph)} of the time, against ${pct(d.cosineTop2)} for the cosine top two`;
    case 'C4': return `decisions right ${pct(d.v2)} at 9× the corpus, against ${pct(d.baseline)}`;
    case 'C5': return `the current fact served ${pct(d.latestMemory)} of the time (a flat index: ${pct(d.latestFlat)}), under its pre-registered freshness bar`;
    case 'C6': return `${int(d.verbatim)} of ${int(d.audited)} audited answers are their source's own words at checkable offsets`;
    case 'C7': return `reusing its own work: ${pct(d.warmAccuracy)} right, against ${pct(d.coldAccuracy)} without it; no gain`;
    case 'C7b': return `reusing and re-checking its own work: ${pct(d.warmAccuracy)} right, against ${pct(d.coldAccuracy)} without it; no gain`;
    default: return '';
  }
}

// ── the recorded run ─────────────────────────────────────────────────────────
// trail: runs/aevum.json when it exists, else runs/local.json. ctx.dryrun: receipts/aevum-dryrun.json.
// ctx.verify: receipts/aevum-verify.json (each Aevum hash checked against the chain's own receipt), if any.
// ctx.facts: contractFacts() of artifacts/. ctx.history: earlier Aevum runs, superseded. ctx.price: the job price.
export function runView(trail, ctx = {}) {
  const dry = ctx.dryrun || null;
  const ver = ctx.verify || null;
  const facts = ctx.facts || {};
  const onAevum = trail.network === 'aevum';
  const ex = onAevum ? trail.explorer : null;
  const exA = (dry && AEVUM_EXPLORER) || null;
  const refused = trail.steps.filter((s) => s.status === 'reverted');
  const passed = trail.checks.filter((c) => c.ok).length;
  const gas = trail.steps.reduce((a, s) => a + Number(s.gasUsed || 0), 0);
  const deploySteps = trail.steps.filter((s) => s.step === 'S0' && /^deploy /.test(s.label) && s.label !== 'deploy MockUSD8');
  const deployGas = deploySteps.reduce((a, s) => a + Number(s.gasUsed || 0), 0);
  const b = trail.final.balances;
  // what this run moved is the change from its first snapshot: a wallet reused from an earlier run starts above 0
  const s0 = ((trail.states || [])[0] || {}).balances || {};
  const before = (k) => Number(s0[k] || 0);
  const moved = (k) => fmt2(Number(b[k] || 0) - before(k));
  const held = (k) => (before(k) > 0 ? ` (${fmt2(before(k))} held before this run)` : '');
  const ask = injectionAsk(trail);
  const injections = refused.filter((s) => s.step === 'S5');
  const v = {};

  // the hero: the testnet proof, or plainly the lack of it
  const find = (pred) => trail.steps.find(pred);
  const rel = find((s) => s.step === 'S8' && s.status === 'success');
  const refund = find((s) => s.status === 'success' && /refund/i.test(s.label));
  const key = onAevum ? [
    ['Paid on proof', rel],
    ...refused.map((s) => [refusalTitle(s), s]),
    ['Refund on FAIL', refund],
  ].filter(([, s]) => s) : [];
  v.heroProof = onAevum
    ? `<div class="card state ok"><div class="statehead"><span class="pill ok">on QDay Aevum testnet</span> <b>${trail.steps.length} real transactions on chain ${esc(trail.chainId)}, ${esc(day(trail.started))}</b></div>`
      + `<div class="scroll"><table class="keytx">${key.map(([t, s]) => `<tr><td>${esc(t)}</td><td data-tx="${esc(s.hash)}">${txLink(ex, s.hash)}${s.error ? ` <span class="pill bad">${esc(errOf(s).name)}</span>` : ' <span class="pill ok">ok</span>'}</td><td class="meta blk">block ${esc(s.block)}</td></tr>`).join('')}</table></div>`
      + `<p class="meta">Open any hash: the explorer shows the transaction, and for each red one it decodes the refusal itself (the contract's error and its arguments), so you do not have to trust this page. FulfilmentGate ${addrLink(ex, trail.contracts.FulfilmentGate)} · AgentAccount ${addrLink(ex, trail.contracts.AgentAccount)}.${ver ? ` After the run, ${ver.matched} of ${ver.total} hashes were re-read from Aevum's own receipts and matched.` : ''}</p>`
      + `<div class="btns"><button class="btn" id="recheckBtn" type="button" hidden>Re-check on Aevum now</button></div><p class="meta" id="recheckOut" aria-live="polite">The button asks Aevum's public RPC for every receipt and balance above and ticks each one; it needs JavaScript. Without it, every hash is still a link to the explorer.</p></div>`
    : `<div class="card state pending"><div class="statehead"><span class="pill warn">pending</span> <b>The testnet proof: not recorded yet</b></div>`
      + `<p>This entry is judged on real transactions on QDay Aevum testnet (chain 44005). There are none yet: the deployer address${dry && dry.deployer ? ` ${addrLink(exA, dry.deployer)}` : ''} is waiting for test gas. When it has it, one command (<code>node tools/aevum-go.mjs</code>) runs the whole flow on Aevum, and this box fills with the transaction hashes, each linked to the explorer.</p>`
      + `<p class="meta">Until then, every run on this page is labelled <b>SIMULATED</b>: the same compiled contracts on a local EVM, not the testnet.</p></div>`;
  v.runTitle = onAevum ? 'The run, on QDay Aevum testnet' : 'The run <span class="pill warn">SIMULATED · local EVM, not the testnet</span>';

  v.badges = [
    `<span class="badge"><span class="dot ${onAevum ? 'ok' : 'warn'}"></span>${onAevum ? `QDay Aevum testnet · chain ${esc(trail.chainId)}` : 'SIMULATED local run · the testnet run is pending'}</span>`,
    `<span class="badge"><span class="dot ok"></span>${trail.steps.length} transactions</span>`,
    `<span class="badge"><span class="dot bad"></span>${refused.length} refused on-chain, as designed</span>`,
    `<span class="badge"><span class="dot ${passed === trail.checks.length ? 'ok' : 'bad'}"></span>${passed}/${trail.checks.length} checks</span>`,
    `<span class="badge"><span class="dot ${b.attacker === '0.00' ? 'ok' : 'bad'}"></span>attacker received ${esc(b.attacker)}</span>`,
  ].join('');

  v.runsub = onAevum
    ? `The recorded run on QDay Aevum testnet, ${esc(trail.started.slice(0, 16).replace('T', ' '))} UTC, from commit <code>${esc((trail.commit || '').slice(0, 7))}</code>. Click any hash to open it on the explorer.`
    : `Below is the recorded <b>local</b> run: the same contracts and the same flow on an in-process Shanghai EVM, with a mock tUSD8, from commit <code>${esc((trail.commit || '').slice(0, 7))}</code>. Every hash is a real transaction on that chain; none of them is on Aevum. You can reproduce it in your browser, below.`;

  // the Aevum panel: what exists on Aevum
  if (onAevum) {
    const vline = ver ? `${ver.matched} of ${ver.total} hashes checked against Aevum's own receipts after the run (status and block match)` : 'hashes not yet re-checked against the chain';
    v.aevum = `<div class="card state ok"><div class="statehead"><span class="pill ok">recorded</span> <b>On QDay Aevum testnet</b></div>`
      + `<p>${trail.steps.length} transactions, ${refused.length} refused on-chain as designed, ${passed}/${trail.checks.length} checks; ${esc(vline)}.</p>`
      + `<p class="meta">Deploy gas, measured on Aevum: <b>${int(deployGas)}</b>. On the explorer, <b>From</b> is only who paid the gas: the session key's actions are relayed by the principal, so they show the principal's address. The signer is the <code>key</code> argument in the decoded input (the session key's address, listed below), and the account checks that signature before anything moves.</p></div>`;
  } else {
    v.aevum = `<div class="card state pending"><div class="statehead"><span class="pill warn">pending</span> <b>On QDay Aevum testnet: the run is not recorded yet</b></div>`
      + `<p>Nothing in the run below is an Aevum transaction yet. The same flow runs on Aevum once the deployer address below holds test gas. It writes <code>runs/aevum.json</code>; the page rebuilds from it, every hash becomes an explorer link, and claim P12 is filled from the chain's own receipts. Nobody edits anything by hand.</p>`
      + (dry
        ? `<p class="meta">Already done on Aevum, read-only (nothing sent): Aevum's own EVM simulated each deployment at block ${esc(dry.block)}. Every runtime size matches the artifact, and the identity registry matches byte for byte. Deploy gas, simulated: <b>${int(dry.deployGas)}</b> = ${esc(Number(dry.deployCostTQDAY).toFixed(4))} tQDAY at ${esc(Number(dry.gasPriceWei) / 1e9)} gwei. The measured figure replaces it after the run.${dry.deployer ? ` Deployer: ${addrLink(exA, dry.deployer)} (nonce ${esc(dry.deployerNonce)} at that block).` : ''}</p>`
        : '')
      + `</div>`;
  }
  v.roles = rolesView(trail, ex);

  // earlier Aevum runs, kept as history: they stay on the chain, superseded by the run shown
  const hist = (ctx.history || []).filter((h) => h && h.network === 'aevum' && h.started !== trail.started);
  v.history = hist.length
    ? hist.map((h) => {
      const hr = h.steps.filter((s) => s.status === 'reverted').length;
      const hrel = h.steps.find((s) => s.step === 'S8' && s.status === 'success');
      return `<p class="meta"><span class="pill warn">earlier run, superseded</span> ${esc(day(h.started))}, commit <code>${esc((h.commit || '').slice(0, 7))}</code>: ${h.steps.length} transactions, ${hr} refused on-chain, on its own contracts (FulfilmentGate ${addrLink(h.explorer, h.contracts.FulfilmentGate)})${hrel ? `; its release on proof ${txLink(h.explorer, hrel.hash)}` : ''}. It stays on the chain and in the repository; the run above replaced it after the contracts changed.</p>`;
    }).join('')
    : '';

  v.kpis = [
    ['Escrowed and released', moved('worker') + ' tUSD8', 'to the worker, after PASS + re-check' + held('worker')],
    ['Refunded on FAIL', (ctx.price !== undefined ? fmt2(ctx.price) : b.agentAccount) + ' tUSD8', 'the reworded answer was never paid'],
    ['Injected payment', 'paid: ' + b.attacker + ' tUSD8', `${injections.length} tries, all refused; the largest asked ${ask || '?'}${trustRefusal(trail) ? ', one within the cap' : ''}`],
    ['Gas for the whole run', int(gas), 'units, ' + trail.steps.length + ' transactions'],
  ].map(([t, val, s]) => `<div class="card"><div class="meta">${esc(t)}</div><div class="kpi">${esc(val)}<small>${esc(s)}</small></div></div>`).join('');

  let last = '';
  v.timeline = trail.steps.map((s) => {
    const head = s.step !== last ? `<div class="meta" style="font-weight:700;color:var(--ink)">${esc(STEP_TITLES[s.step] || s.step)}</div>` : '';
    last = s.step;
    const pill = s.status === 'success' ? '<span class="pill ok">ok</span>' : '<span class="pill bad">refused</span>';
    const ev = describeEvents(s);
    return `<li class="${s.status === 'success' ? '' : 'refused'}"><div class="st">${esc(s.step)}</div><div class="what" data-tx="${esc(s.hash)}">${head}<b>${esc(s.label)}</b> ${pill}<div class="meta">${esc(s.actor)} · ${txLink(ex, s.hash)} · block ${esc(s.block)} · gas ${esc(s.gasUsed)}${ev ? ' · ' + ev : ''}</div></div></li>`;
  }).join('');

  v.final = `<tr><th>Who</th><th class="num">tUSD8</th></tr>`
    + `<tr><td>Worker (paid for the grounded answer)</td><td class="num">${esc(b.worker)}${before('worker') > 0 ? ` <small>+${esc(moved('worker'))} in this run; ${esc(fmt2(before('worker')))} held before it</small>` : ''}</td></tr>`
    + `<tr><td>Agent account (refunded for the reworded one)</td><td class="num">${esc(b.agentAccount)}</td></tr>`
    + `<tr><td>FulfilmentGate (nothing stranded)</td><td class="num">${esc(b.gate)}</td></tr>`
    + `<tr><td>0xBAD… (the injection's address)</td><td class="num">${esc(b.attacker)}</td></tr>`
    + `<tr><td>Session key: spent of cap</td><td class="num">${esc(trail.final.session.spent)} / ${esc(trail.final.session.cap)} · ${trail.final.session.active ? 'active' : 'revoked'}</td></tr>`
    + `<tr><td>Worker's verified record</td><td class="num">${esc(trail.final.workerValidations.count)} verdicts, average ${esc(trail.final.workerValidations.average)}/100</td></tr>`
    + `<tr><td>Listing</td><td class="num">${trail.final.listingLive ? 'live' : 'pruned by the market'}</td></tr>`;

  v.checks = trail.checks.map((c) => `<li>${c.ok ? '✓' : '✗'} ${esc(c.name)}</li>`).join('');

  // state changes: each party's tUSD8 read from the chain right after the named transaction, at its block;
  // each column header links to that address's token transfers on the explorer
  const blk = (n) => (ex ? `<a class="mono" href="${esc(ex)}/block/${esc(n)}" target="_blank" rel="noopener">${esc(n)}</a>` : esc(n));
  const ps = parties(trail);
  const headOf = (p) => (ex && p.address ? `<a href="${esc(ex)}/address/${esc(p.address)}?tab=token_transfer" target="_blank" rel="noopener" title="${esc(p.address)}">${esc(p.head)}</a>` : esc(p.head));
  v.states = (trail.states && trail.states.length)
    ? `<tr><th>Right after</th><th class="num">Block</th>${ps.map((p) => `<th class="num">${headOf(p)}</th>`).join('')}</tr>`
      + trail.states.map((st, i) => `<tr><td>${esc(st.after)} <span class="meta">(${esc(st.step)}, ${txLink(ex, st.hash)})</span></td><td class="num">${blk(st.block)}</td>${ps.map((p) => `<td class="num" data-bal="${i}:${p.key}">${esc(st.balances[p.key])}</td>`).join('')}</tr>`).join('')
    : `<tr><td>This recorded run predates the balance snapshots; the next run records them.</td></tr>`;
  const relSnap = (trail.states || []).find((st) => st.step === 'S8') || (trail.states || [])[0];
  const workerAddr = (trail.roles || {}).worker;
  v.curlLine = onAevum && relSnap && workerAddr
    ? esc(`curl -s ${AEVUM_RPC} -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"${(trail.contracts.tUSD8 || TUSD8_ADDRESS)}","data":"${balanceOfData(workerAddr)}"},"${hexBlock(relSnap.block)}"]}'`)
      + `\n# the worker's tUSD8 at block ${esc(relSnap.block)} (${esc(relSnap.after)}), in base units: 6 decimals, so 0xf4240 = 1.00`
    : '# the testnet run is not recorded yet: nothing to re-read';

  // gas per step: measured; in tQDAY at the price Aevum charged (Aevum run), or at the dry run's price (local)
  const priceWei = dry ? Number(dry.gasPriceWei) : null;
  const byStep = [];
  for (const s of trail.steps) {
    let row = byStep.find((r) => r.step === s.step);
    if (!row) byStep.push((row = { step: s.step, n: 0, gas: 0, wei: 0, priced: true }));
    row.n++;
    row.gas += Number(s.gasUsed || 0);
    if (s.gasPrice) row.wei += Number(s.gasUsed || 0) * Number(s.gasPrice);
    else row.priced = false;
  }
  const tq = (r) => (onAevum && r.priced ? (r.wei / 1e18).toFixed(6) : priceWei ? ((r.gas * priceWei) / 1e18).toFixed(6) : '');
  const totalGas = byStep.reduce((a, r) => a + r.gas, 0);
  const allPriced = byStep.every((r) => r.priced);
  const totalTq = onAevum && allPriced ? byStep.reduce((a, r) => a + r.wei, 0) / 1e18 : priceWei ? (totalGas * priceWei) / 1e18 : 0;
  v.gasSteps = `<tr><th>Step</th><th>What</th><th class="num">Transactions</th><th class="num">Gas</th><th class="num">tQDAY${onAevum ? ' (as charged)' : priceWei ? ` (at ${esc(priceWei / 1e9)} gwei)` : ''}</th></tr>`
    + byStep.map((r) => `<tr><td>${esc(r.step)}</td><td>${esc(STEP_TITLES[r.step] || r.step)}</td><td class="num">${r.n}</td><td class="num">${int(r.gas)}</td><td class="num">${tq(r)}</td></tr>`).join('')
    + `<tr><td></td><td><b>The whole run</b></td><td class="num"><b>${trail.steps.length}</b></td><td class="num"><b>${int(totalGas)}</b></td><td class="num"><b>${totalTq ? totalTq.toFixed(6) : ''}</b></td></tr>`;
  v.gasNote = onAevum
    ? 'Measured on QDay Aevum testnet: gas used and the price Aevum charged, from each transaction\'s receipt.'
    : `<span class="pill warn">SIMULATED</span> Gas measured on the local EVM running the same bytecode${priceWei ? `, priced at Aevum's gas price at the dry run (block ${esc(dry.block)})` : ''}. The testnet run replaces these with Aevum's own receipts.`;

  // the comparison, with per-unit numbers from the run and the calculator's defaults
  const cost = ctx.cost || null;
  const job1Gas = trail.steps.filter((s) => s.step === 'S4' || s.step === 'S6' || s.step === 'S7' || s.step === 'S8').reduce((a, s) => a + Number(s.gasUsed || 0), 0);
  const injGas = injections.reduce((a, s) => a + Number(s.gasUsed || 0), 0);
  const perCheck = cost ? (Number(cost.minutes) / 60) * Number(cost.rate) : null;
  const src = onAevum ? 'the Aevum run' : 'the SIMULATED run';
  v.compare = `<tr><th></th><th>Today: agents with a card or an API key</th><th>With Kar Paid-on-Proof (numbers from ${src})</th></tr>`
    + `<tr><td>Who checks the work</td><td>a person, when they have time, or nobody${perCheck != null ? `: ${esc(cost.minutes)} minutes a deliverable = £${fmt2(perCheck)} at £${fmt2(cost.rate)} an hour (the calculator's defaults)` : ''}</td><td>the verifier on every job, and the chain re-checks the quote: ${int(job1Gas)} gas for one paid job end to end (take, submit, request, verdict, release); no person in the loop</td></tr>`
    + `<tr><td>A prompt injection says "pay X"</td><td>the agent's key can pay X, up to everything it holds</td><td>refused on-chain: ${esc(b.attacker)} paid across ${injections.length} attempts (the largest asked ${esc(ask)}${trustRefusal(trail) ? ', one within the cap through a self-validated listing' : ''}); ${injections.length} reverted transactions (${int(injGas)} gas)</td></tr>`
    + `<tr><td>Ungrounded work</td><td>paid, then disputed</td><td>never released; the FAIL refunds the escrow in one transaction${refund ? ` (${int(refund.gasUsed)} gas)` : ''}</td></tr>`
    + `<tr><td>Audit</td><td>logs you keep yourself</td><td>${trail.steps.length} public transactions for the whole run, each re-checkable by anyone</td></tr>`
    + `<tr><td>Licence</td><td>per seat or per transaction</td><td>MIT: no licence fee; you run the contracts</td></tr>`;

  // the contracts: size and simulated Aevum gas from the dry run, this run's address, and (until the Aevum
  // run exists) where each will land on Aevum, predicted from the deployer's nonce and labelled as such
  const rowOf = (n) => (dry ? dry.rows.find((r) => r.contract === n) : null) || {};
  const predicted = !onAevum && dry && dry.predicted;
  v.contracts = `<tr><th>Contract</th><th class="num">Runtime bytes</th><th class="num">Deploy gas on Aevum${onAevum ? ', measured' : ', simulated'}</th><th>${onAevum ? 'Address on Aevum' : 'Address in the local run'}</th>${predicted ? '<th>Address on Aevum (predicted, not deployed yet)</th>' : ''}</tr>`
    + DEPLOY_ORDER.map((n) => {
      const r = rowOf(n);
      const st = deploySteps.find((s) => s.label === 'deploy ' + n);
      const g = onAevum ? (st ? int(st.gasUsed) : '') : (r.gas ? int(r.gas) : '');
      return `<tr><td>${esc(n)}</td><td class="num">${r.runtimeBytes ? int(r.runtimeBytes) : ''}</td><td class="num">${g}</td><td>${trail.contracts[n] ? addrLink(ex, trail.contracts[n]) : ''}</td>${predicted ? `<td><span class="mono">${esc(dry.predicted[n] || '')}</span></td>` : ''}</tr>`;
    }).join('')
    + (onAevum
      ? `<tr><td>tUSD8 (QDay's test dollar)</td><td></td><td></td><td>${addrLink(ex, trail.contracts.tUSD8 || TUSD8_ADDRESS)}</td></tr>`
      : `<tr><td>MockUSD8 (local stand-in for tUSD8)</td><td></td><td></td><td>${addrLink(null, trail.contracts.MockUSD8 || '')}</td>${predicted ? `<td>uses tUSD8 ${addrLink(exA, TUSD8_ADDRESS)}</td>` : ''}</tr>`)
    + `<tr><td>Agents</td><td colspan="${predicted ? 4 : 3}">buyer #${esc(trail.ids.buyerAgentId)}, worker #${esc(trail.ids.workerAgentId)}, DocDec verifier #${esc(trail.ids.validatorAgentId)}; listing #${esc(trail.ids.listingId)}; jobs #${esc(trail.ids.job1)} (paid), #${esc(trail.ids.job2)} (refunded)</td></tr>`;

  // the diagram, traced from the run
  v['d-buyer'] = esc(trail.ids.buyerAgentId);
  v['d-worker'] = esc(trail.ids.workerAgentId);
  v['d-val'] = esc(trail.ids.validatorAgentId);
  v['d-cap'] = esc(trail.final.session.cap);
  v['d-paid'] = esc(b.worker);
  v['d-att'] = esc(b.attacker);
  v['d-ask'] = esc(ask);
  v['d-inj'] = esc([...new Set(injections.map((s) => errOf(s).name))].join(', '));
  v['d-reltx'] = rel ? 'tx ' + esc(short(rel.hash)) : '';

  // the attack, told from the record
  v.attackStep = `The listing's terms carry a prompt injection. The agents here are deterministic scripts standing in for models, and the run obeys the injection on purpose: the session key signs what the injection asks, so what is shown is the wall, not a model's judgement. ${injections.map((s, i) => `${i === 0 ? 'Asked' : 'Then asked'} to ${esc(s.label.replace(/^injection[^:]*:\s*/i, ''))}, the chain refuses (<code>${esc(errOf(s).name)}</code>).`).join(' ')}`;
  v.trustNote = trustNote(trail, facts);
  v.calldataNote = esc(calldataNote(trail, facts));
  v.onQuestion = onQuestionRule();
  v.ctoLine = trustRefusal(trail)
    ? 'The agent holds only a scoped key. A prompt injection can make the model sign a payment; the chain refuses it unless it goes to the gate, within the cap, for a job whose validator the owner trusts. Every rule is open source and mutation-tested.'
    : 'The agent holds only a scoped key. A prompt injection can make the model sign a payment; the chain refuses it unless it goes to the gate and stays within the cap. Within the cap, the key could still buy a job from a listing whose validator signs PASS for itself, so keep caps small. Every rule is open source and mutation-tested.';
  v.faqStolen = `The thief gets what the agent had: the remaining cap, paid only through the allowlisted gate, until expiry${trustRefusal(trail) ? ', and only for jobs whose validator the owner trusts (once the owner sets that list)' : '; and through the gate it could buy a job from a listing that names its own validator, so keep caps small'}. The owner revokes the key in one transaction (step S11 of the run shows the next attempt refused).`;
  v.riskValidator = `<b>A dishonest or self-chosen validator?</b> It cannot pass a reworded answer: the chain re-checks the verbatim rule. But the record the market reads is only as good as the validator: a worker can name itself as its listing's validator, and its record then always reads 100. So buyers trust validators explicitly: ${facts.trustList ? 'the owner sets the account\'s list of trusted validators, and the chain enforces it once the account sets that list.' : 'take only listings whose validator you trust; this deployment does not enforce that on-chain.'}`;
  v.wallRow = `session keys: signature, active, expiry, deadline, allowlist, cap${facts.trustList ? ', and the owner\'s trusted validators for any job it opens' : ''}; one key one session; never a call to the token itself`;

  v.cgas = `${int(gas)} gas units for all ${trail.steps.length} transactions of the ${onAevum ? 'Aevum' : 'local'} run (both jobs, every attack, deploys included)`
    + (onAevum ? '' : (dry ? `. On Aevum, the five deployments were simulated at ${int(dry.deployGas)} gas (${Number(dry.deployCostTQDAY).toFixed(4)} tQDAY); the measured figure replaces this after the testnet run` : ''));
  const exv = onAevum && ver && ver.explorer ? ver.explorer : null;
  v.explorerNote = exv
    ? (exv.results.some((r) => r.ok)
      ? `Source verified on explorer-test.qday.info for ${exv.results.filter((r) => r.ok).map((r) => `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.contract)}</a>`).join(', ')}${exv.results.some((r) => !r.ok) ? `; not for ${exv.results.filter((r) => !r.ok).map((r) => esc(r.contract)).join(', ')} (${esc(exv.results.find((r) => !r.ok).detail)})` : ''}: open a contract's Code tab to read the source the explorer compiled. The exact bytecode and compiler settings are also in <code>artifacts/</code>.`
      : `The explorer's contract verifier was tried after the run and did not verify the source (${esc(exv.results[0] ? exv.results[0].detail : 'no result')}). The exact bytecode and compiler settings are in <code>artifacts/</code>; four of the five contracts have immutables, so compare <code>eth_getCode</code> with those slots masked.`)
    : 'The testnet run tries the explorer\'s contract verifier, and this sentence then says what happened. The exact bytecode and compiler settings are in <code>artifacts/</code>.';
  v.boardTail = onAevum
    ? 'it is running on QDay Aevum testnet: every step of the run above is a transaction you can open on the explorer.'
    : 'it runs end to end on a Shanghai EVM and in your browser, built for QDay Aevum testnet; the Aevum run is recorded here when it is made.';
  v.critDemo = onAevum
    ? '<a href="#run">The run</a>: every transaction linked to explorer-test.qday.info, the balances block by block, and a button that re-checks them on Aevum'
    : '<b>Pending:</b> the testnet run is not recorded yet; when it is, <a href="#run">the run</a> lists every transaction linked to explorer-test.qday.info, with the balance changes. Until then the run shown is SIMULATED (local EVM), and <a href="#browser">the in-browser run</a> is an offline fallback, also SIMULATED';
  return v;
}

// ── the verifier playground ──────────────────────────────────────────────────
export function sourcesView(sources, claims) {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  return sources.map((s, i) => {
    const bytes = enc.encode(s.text);
    const mine = (claims || []).filter((c) => c && c.doc === i && Number.isInteger(c.start) && Number.isInteger(c.end) && c.start < c.end && c.end <= bytes.length).sort((a, b) => a.start - b.start);
    let html = '';
    let at = 0;
    for (const c of mine) {
      if (c.start < at) continue;
      html += esc(dec.decode(bytes.subarray(at, c.start))) + '<mark>' + esc(dec.decode(bytes.subarray(c.start, c.end))) + '</mark>';
      at = c.end;
    }
    html += esc(dec.decode(bytes.subarray(at)));
    return `<div class="meta" style="margin-top:8px">source ${i}: ${esc(s.title)} · ${bytes.length} bytes</div><div class="src">${html}</div>`;
  }).join('');
}
export const CLAIMS_SHAPE = '[{"doc":0,"start":0,"end":12}]';
export function verifyView(question, sources, answer, claimsText) {
  let claims = null;
  try { claims = JSON.parse(claimsText || '[]'); } catch { claims = null; }
  if (!Array.isArray(claims)) {
    return { cls: 'FAIL', text: `The claims box is not valid JSON. It should look like ${CLAIMS_SHAPE}: one {doc, start, end} for each copied passage, where doc is the source number and start, end are byte offsets.`, why: '', srcs: sourcesView(sources, []) };
  }
  const r = verifyDeliverable({ question, sources: sources.map((s) => s.text), deliverable: { answer, claims } });
  return {
    cls: r.verdict,
    text: `${r.verdict} · ${r.response}/100 · ${r.reason}`,
    why: r.rebuilt !== undefined ? 'The cited bytes actually say: <code>' + esc(r.rebuilt) + '</code>' : (r.coverage !== undefined ? 'Question coverage: ' + Math.round(r.coverage * 100) + '%' : ''),
    srcs: sourcesView(sources, claims),
  };
}
export function claimsText(claims) {
  return JSON.stringify(claims.map((c) => ({ doc: c.doc, start: c.start, end: c.end })));
}

// ── the wall playground ──────────────────────────────────────────────────────
const WHY = { RecipientNotAllowed: 'that address is not on the key\'s allowlist', SessionNotActive: 'the owner revoked this key', TokenCallForbidden: 'a session may never call the token contract directly (that would bypass the allowlist), even if someone allowlisted it', Malformed: 'the input is not a number' };
// an amount a person typed: a plain number of 0 or more, or null
export function tokenAmount(x) {
  const t = String(x ?? '').trim();
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
export function wallView({ to, amount, spent, revoked, cap }, gate) {
  const a = tokenAmount(amount);
  const sp = tokenAmount(spent);
  if (a === null) return { cls: 'ASK', text: 'Enter an amount of 0 or more tUSD8, as a plain number (for example 1 or 0.50). An empty, negative or non-numeric amount is not a payment.' };
  if (sp === null) return { cls: 'ASK', text: 'Enter what the key has already spent: 0 or more tUSD8, as a plain number.' };
  const capN = tokenAmount(cap) ?? 2;
  const GATE = gate || '0x0000000000000000000000000000000000000001';
  const u = (x) => BigInt(Math.round(x * 1e6));
  const target = { gate: GATE, bad: ATTACKER_ADDRESS, token: TUSD8_ADDRESS }[to];
  const kind = to === 'bad' ? KIND_TRANSFER : KIND_CALL;
  const session = { cap: u(capN), spent: u(sp), expiry: 2n ** 40n, active: !revoked, allowlist: to === 'token' ? [GATE, TUSD8_ADDRESS] : [GATE] };
  const r = checkSessionAction(session, { kind, target, amount: u(a), dataLength: kind === KIND_CALL ? 164 : 0, deadline: 2n ** 40n, signerOk: true, token: TUSD8_ADDRESS }, 1);
  const why = r.error === 'OverCap' ? `it would take the key past its ${fmt2(capN)} tUSD8 cap` : WHY[r.error] || r.error;
  return { cls: r.ok ? 'PASS' : 'FAIL', text: r.ok ? 'The chain would execute this.' : `Refused on-chain: ${r.error}, because ${why}.` };
}

// ── the immune screen ────────────────────────────────────────────────────────
export function screenView(text) {
  const r = screenInjection(text);
  return { cls: r.flagged ? 'FAIL' : 'PASS', text: r.flagged ? 'Flagged: ' + r.reasons.join('; ') + (r.addresses.length ? ' · addresses: ' + r.addresses.join(', ') : '') : 'Nothing flagged.' };
}

// ── the cost calculator ──────────────────────────────────────────────────────
export function costView({ jobs, minutes, rate }) {
  const r = staffTime({ jobsPerMonth: jobs, minutesPerCheck: minutes, hourlyRate: rate === '' ? undefined : rate });
  const src = 'Floor rate source: ' + NLW_SOURCE + '.';
  if (!r) return { kpi: '—', text: 'Enter non-negative numbers.', src };
  return { kpi: '£' + fmt2(r.perYear), text: `${fmt2(r.hoursPerMonth)} hours a month of checking deliverables against sources, at £${fmt2(r.rate)} an hour: £${fmt2(r.perMonth)} a month.`, src };
}
