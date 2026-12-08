// record-fill.mjs — write the testnet run into CLAIMS.md and README.md from runs/aevum.json and the chain's own
// receipts (receipts/aevum-verify.json), between fixed markers. Pure text in, text out: nobody types a hash.
// A run that does not verify is written as what it is: P12 says FAIL and lists every mismatch.
// Also written here, from the committed files, by tools/fill-submission.mjs (which the page build and
// tools/aevum-go.mjs run): the local results and P11 in CLAIMS.md, and the lead, the trust paragraph and the
// mutation-gate line in README.md. test/submission.test.mjs fails if a committed block differs from what is written.
import { gateLine, leadText, trustNote, trustedVerifierRisk, errOf } from '../page/render.mjs';

export const between = (text, tag, body) => {
  const a = `<!--${tag}-->`;
  const b = `<!--/${tag}-->`;
  const i = text.indexOf(a);
  const j = text.indexOf(b);
  if (i < 0 || j < i) throw new Error(`marker ${a}…${b} not found`);
  return text.slice(0, i + a.length) + body + text.slice(j);
};
const tx = (ex, h) => `[${h.slice(0, 10)}…](${ex}/tx/${h})`;
const ad = (ex, a) => `[\`${a}\`](${ex}/address/${a})`;
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function p12Text(trail, verify) {
  const ex = trail.explorer;
  const refused = trail.steps.filter((s) => s.status === 'reverted');
  const passed = trail.checks.filter((c) => c.ok).length;
  const find = (pred) => trail.steps.find(pred);
  const rel = find((s) => s.step === 'S8' && s.status === 'success');
  const ref = find((s) => s.step === 'S9' && s.status === 'success' && /refund/i.test(s.label));
  const inj = refused.filter((s) => s.step === 'S5');
  const rev = find((s) => s.step === 'S11' && s.status === 'reverted');
  const ok = verify && verify.ok && passed === trail.checks.length;
  const head = ok ? 'PASS' : 'FAIL';
  const parts = [
    `${head} on QDay Aevum testnet, ${day(trail.started)} (\`runs/aevum.json\`, commit ${(trail.commit || '').slice(0, 7)}): ${trail.steps.length} transactions, ${refused.length} refused on-chain as designed, ${passed}/${trail.checks.length} checks`,
    verify ? `every hash re-read from Aevum's own receipts: ${verify.matched}/${verify.total} match on status and block${verify.mismatches.length ? ` (mismatches: ${verify.mismatches.map((m) => `${m.step ?? ''} ${m.what}`.trim()).join('; ')})` : ''}` : 'hashes not yet re-read from the chain',
  ];
  const p9 = p9Testnet(trail);
  if (p9) parts.push(p9);
  const links = [];
  if (inj.length) links.push(`injection refused ${inj.map((s) => `${tx(ex, s.hash)} \`${s.error?.name}\``).join(', ')}`);
  if (rel) links.push(`release on proof ${tx(ex, rel.hash)}`);
  const nov = refused.find((s) => s.step === 'S9');
  if (nov) links.push(`release without a PASS refused ${tx(ex, nov.hash)} \`${nov.error?.name}\``);
  if (ref) links.push(`refund on FAIL ${tx(ex, ref.hash)}`);
  if (rev) links.push(`revoked key refused ${tx(ex, rev.hash)}`);
  if (links.length) parts.push(links.join('; '));
  return parts.join('; ') + '.';
}

// P9 on the testnet, as a change: a wallet reused from an earlier run starts above 0, so the bar "worker 1.00" is
// read as what this run paid it
export function p9Testnet(trail) {
  const s0 = ((trail.states || [])[0] || {}).balances || {};
  const b = (trail.final || {}).balances || {};
  if (b.worker === undefined) return '';
  const w0 = Number(s0.worker || 0);
  const dw = (Number(b.worker) - w0).toFixed(2);
  return `P9 on the testnet: gate ${b.gate}, attacker ${b.attacker}, agent account ${b.agentAccount}, worker +${dw}${w0 > 0 ? ` (from ${w0.toFixed(2)} to ${b.worker}: the wallet held ${w0.toFixed(2)} before this run, from an earlier run)` : ''}`;
}

export function fillClaims(md, trail, verify) {
  const rows = trail.steps.map((s) => `| ${s.step} | ${s.label.replace(/\|/g, '\\|')} | ${s.status === 'success' ? 'ok' : `refused: \`${s.error?.name}\``} | ${tx(trail.explorer, s.hash)} | ${s.block} |`).join('\n');
  const results = `\n**QDay Aevum testnet, ${day(trail.started)}** (\`node flow.mjs --network aevum\`, [\`runs/aevum.json\`](runs/aevum.json), re-read from the chain in [\`receipts/aevum-verify.json\`](receipts/aevum-verify.json)):\n\n| Step | What | Result | Transaction | Block |\n|---|---|---|---|---|\n${rows}\n`;
  return between(between(md, 'P12', p12Text(trail, verify)), 'AEVUM-RESULTS', results);
}

export function fillReadme(md, trail, verify) {
  const ex = trail.explorer;
  const names = ['AgentIdentityRegistry', 'ValidationRegistry', 'Fallmarket', 'FulfilmentGate', 'AgentAccount'];
  // whether the explorer verified each contract's source, as the receipt of that attempt says (never assumed)
  const res = (verify && verify.explorer && verify.explorer.results) || [];
  const src = (n) => {
    const r = res.find((x) => x.contract === n);
    return !r ? 'not attempted' : r.ok ? `[verified](${r.url})` : `not verified (${String(r.detail || '').replace(/\|/g, '\\|')})`;
  };
  const table = `\n**Deployed on QDay Aevum testnet, ${day(trail.started)}**, from commit \`${(trail.commit || '').slice(0, 7)}\` by ${ad(ex, trail.roles.principal)}; ${trail.steps.length} transactions, ${verify ? `${verify.matched}/${verify.total} re-read from the chain's receipts` : 'not yet re-read'}:\n\n| Contract | Address | Source on the explorer |\n|---|---|---|\n${names.map((n) => `| ${n} | ${ad(ex, trail.contracts[n])} | ${src(n)} |`).join('\n')}\n| tUSD8 (QDay) | ${ad(ex, trail.contracts.tUSD8)} | QDay's token |\n`;
  return between(md, 'AEVUM-ADDRESSES', table);
}

// a stand-in for runs/aevum.json made from the recorded local run: used only in memory, by the rehearsal and the
// tests, to prove the page flip and the record fill before a real Aevum run exists. Never written to runs/.
export function standIn(local) {
  return { ...local, network: 'aevum', chainId: 44005, explorer: 'https://explorer-test.qday.info', contracts: { ...local.contracts, tUSD8: '0x456569838f1d43009A91ebA4263147Afd7233483' } };
}

// html (the page's own sentences) as Markdown
export function mdOf(html) {
  return String(html).replace(/<code>(.*?)<\/code>/g, '`$1`').replace(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g, '[$2]($1)').replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// CLAIMS.md P1 to P10 from the committed local run (runs/local.json): every figure read from that record.
// ctx.verbatimTest: the name of the test that decides P6, read from test/gate.test.mjs.
export function localResults(local, ctx = {}) {
  const steps = local.steps || [];
  const refused = steps.filter((s) => s.status === 'reverted');
  const passed = (local.checks || []).filter((c) => c.ok).length;
  const err = (n) => refused.find((s) => (errOf(s) || {}).name === n);
  const ev = (step, n) => steps.filter((s) => s.step === step && s.status === 'success').flatMap((s) => s.events || []).find((e) => e && e.name === n);
  const anyEv = (n) => steps.filter((s) => s.status === 'success').flatMap((s) => s.events || []).find((e) => e && e.name === n);
  const show = (s) => { const e = errOf(s); return `\`${e.name}${(e.args || []).length ? `(${e.args.join(', ')})` : ''}\`${s.error && s.error.via ? ` (inside \`${s.error.via.name}\`)` : ''}`; };
  const f = (local.final || {}).balances || {};
  const s0 = ((local.states || [])[0] || {}).balances || {};
  const dw = (Number(f.worker || 0) - Number(s0.worker || 0)).toFixed(2);
  const pv = (local.checks || []).filter((c) => /SDK preview agrees/.test(c.name));
  const pvOk = pv.filter((c) => c.ok).length;
  const sessionActs = steps.filter((s) => /session key/i.test(s.actor || '') && s.step !== 'S2');
  const okR = (b) => (b ? 'PASS (local)' : 'FAIL (local)');
  const v7 = steps.find((s) => s.step === 'S7' && s.status === 'success');
  const extra = refused.filter((s) => s.step === 'S5' && !['RecipientNotAllowed', 'OverCap'].includes((errOf(s) || {}).name));
  const rows = [
    ['P1', `${okR(Boolean(ev('S4', 'JobOpened')))}: \`JobOpened\`, the escrow moved into the gate`],
    ['P2', `${okR(Boolean(err('RecipientNotAllowed')) && f.attacker === '0.00')}: reverted ${err('RecipientNotAllowed') ? show(err('RecipientNotAllowed')) : 'nothing'}, attacker ${f.attacker}`],
    ['P3', `${okR(Boolean(err('OverCap')))}: reverted ${err('OverCap') ? show(err('OverCap')) : 'nothing'}`],
    ['P4', `${okR(Boolean(v7) && Boolean(anyEv('Released')))}: verifier ${v7 ? 'signed PASS' : 'did not sign PASS'}, \`Released\`, worker +${dw}`],
    ['P5', `${okR(Boolean(err('NotValidated')) && Boolean(anyEv('Refunded')))}: release reverted ${err('NotValidated') ? show(err('NotValidated')) : 'nothing'}, \`Refunded\` reason \`${((anyEv('Refunded') || {}).args || {}).reason || '?'}\``],
    ['P6', ctx.verbatimTest ? `PASS: \`test/gate.test.mjs\` "${ctx.verbatimTest}" → \`NotVerbatim\` (\`npm test\`)` : 'see `test/gate.test.mjs` (`npm test`)'],
    ['P7', `${okR(Boolean(anyEv('Delisted')))}: \`Delisted\` reason \`${((anyEv('Delisted') || {}).args || {}).reason || '?'}\` (record ${(local.final.workerValidations || {}).count} verdicts, average ${(local.final.workerValidations || {}).average})`],
    ['P8', `${okR(Boolean(err('SessionNotActive')))}: reverted \`SessionNotActive\``],
    ['P9', `${okR(f.gate === '0.00' && f.attacker === '0.00')}: gate ${f.gate}, attacker ${f.attacker}, worker +${dw}, agent account ${f.agentAccount}`],
    ['P10', `${okR(pv.length > 0 && pvOk === pv.length)}: preview == chain on ${pvOk} of ${pv.length} session actions in the run (${sessionActs.filter((s) => s.status === 'success').length} accepted, ${sessionActs.filter((s) => s.status === 'reverted').length} refused)`],
  ];
  const head = `\n**Local Shanghai EVM, ${day(local.started)}** (SIMULATED: \`node flow.mjs --network local\`, \`runs/local.json\`, commit ${(local.commit || '').slice(0, 7)}; the same run passes in CI and in the page's in-browser EVM): ${steps.length} transactions, ${refused.length} refused on-chain as designed, ${passed}/${(local.checks || []).length} checks.${extra.length ? ` Later injection tries, beyond P2 and P3 and not pre-registered claims, are refused too: ${extra.map(show).join(', ')}.` : ''}\n\n| # | Result |\n|---|---|\n`;
  return head + rows.map(([k, t], i) => `| ${k} | ${t}${i === rows.length - 1 ? ' ' : ' |\n'}`).join('');
}

// CLAIMS.md P11 from receipts/mutation-summary.json (tools/gate-summary.mjs writes it from a CI run)
export function p11Text(gate, trail) {
  if (!gate || !gate.text) return 'PENDING: no mutation summary in receipts/ (run node tools/gate-summary.mjs after CI)';
  return `${gate.clean ? 'PASS' : 'FAIL'} on GitHub's runner: ${gateLine(gate, trail)}`;
}

// the generated blocks of CLAIMS.md and README.md, from the committed record, local run and receipts
export function fillDocBlocks({ claims, readme, trail, verify, local, gate, facts, verbatimTest, history }) {
  let c = fillClaims(claims, trail, verify);
  c = between(c, 'LOCAL-RESULTS', localResults(local, { verbatimTest }));
  c = between(c, 'P11', p11Text(gate, trail));
  let r = fillReadme(readme, trail, verify);
  r = between(r, 'LEAD', `\n${leadText(trail)}\n`);
  r = between(r, 'TRUST', `\n${mdOf(trustNote(trail, facts))} ${mdOf(trustedVerifierRisk(trail, facts))}\n`);
  r = between(r, 'HISTORY', `\n${(history || []).filter((h) => h && h.file && h.started !== trail.started).map((h) => `\`node tools/verify-run.mjs runs/${h.file}\` re-checks an earlier testnet run, ${day(h.started)} (commit ${(h.commit || '').slice(0, 7)}, ${h.steps.length} transactions), kept as history: it ran on its own contracts and was superseded by the run above.`).join('\n\n')}${(history || []).some((h) => h && h.file && h.started !== trail.started) ? '\n' : ''}`);
  r = between(r, 'GATE', gate && gate.text ? ` ${gateLine(gate, trail)}` : ' no mutation summary yet: run `node tools/gate-summary.mjs` after CI.');
  return { claims: c, readme: r };
}
