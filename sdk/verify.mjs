// verify.mjs — the DocDec verifier rule for a deliverable, as a pure kernel (no I/O, no deps, never throws).
//
// A deliverable is an answer plus claims. Each claim cites a byte range [start, end) of one source document.
// PASS needs all of:
//   1. at least one claim (an empty answer is a REFUSAL: honest, but nothing to pay for),
//   2. every claim inside its document, ranges well-formed, at most MAX_CLAIMS claims and MAX_DOCS documents,
//   3. VERBATIM: the answer is exactly the cited byte ranges joined by single spaces (the reader may only copy),
//   4. WHOLE SENTENCES: each cited range is one whole sentence of its document, by the sentence rule below
//      (the same one the copy-only reader uses), so a few keywords lifted out of a sentence cannot pass,
//   5. ON-QUESTION: the copied words cover at least `minCoverage` of the question's content terms.
// Rules 1 to 3 are the same rules FulfilmentGate re-runs on-chain before it releases money. Rules 4 and 5 are
// the verifier's judgement, which the chain does not re-run; the verifier signs it into the ERC-8004
// Validation Registry and the gate waits for that signature.
// What this does NOT prove: rule 5 counts shared key terms, nothing more. A whole copied sentence that only
// repeats the question's words still passes; it is not a check that the answer is right or complete.
// Offsets are UTF-8 BYTE offsets, because that is what the chain slices.

export const MAX_DOCS = 16;
export const MAX_CLAIMS = 8;
export const DEFAULT_MIN_COVERAGE = 0.5;
export const TAG = 'docdec-verbatim-v1';

// Each rule in one plain line, for the page and for anyone reading a verdict. chain: true marks the rules
// FulfilmentGate re-runs on-chain; chain: false marks the verifier's own signed judgement.
export const RULES = [
  { id: 'claimed', chain: true, text: 'the answer cites at least one span of a source; no citation is a refusal, not a pass' },
  { id: 'in-range', chain: true, text: 'every claimed span sits inside its source, at most 8 spans from at most 16 sources' },
  { id: 'verbatim', chain: true, text: 'the answer is exactly the claimed spans, joined by single spaces' },
  { id: 'whole-sentence', chain: false, text: 'every claimed span is a whole sentence copied from the source' },
  { id: 'on-question', chain: false, text: "at least half the question's key terms appear in the answer" },
];
export const NOT_PROVEN = "key-term coverage is not a check that the answer is right: a whole copied sentence that repeats the question's words still passes";

const STOP = new Set(('a an and are as at be by can do does for from has have how in is it its of on or ' +
  'that the this to was what when where which who why will with must should may would could shall ' +
  'there their they them then than these those into onto about any each every also only not no yes').split(' '));

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function utf8(text) {
  return typeof text === 'string' ? enc.encode(text) : new Uint8Array(0);
}

export function bytesEqual(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// Content terms: lowercase alphanumeric runs of 3+ characters that are not stopwords.
export function terms(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  const seen = new Set();
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

// Share of the question's content terms that appear in the copied text. No question terms -> 0.
export function coverage(question, copied) {
  const q = terms(question);
  if (q.length === 0) return 0;
  const have = new Set(terms(copied));
  let hit = 0;
  for (const t of q) {
    if (have.has(t)) hit += 1;
  }
  return hit / q.length;
}

// Sentences of `doc` as { text, start, end } with BYTE offsets. A sentence ends at . ! ? or a line break;
// leading whitespace and markdown list/heading markers are trimmed off the span, never rewritten. Spans
// shorter than 12 characters are fragments, not sentences. The reader copies only these spans, and the
// verifier accepts only these spans, so the two can never disagree about what a sentence is.
export function sentences(doc) {
  if (typeof doc !== 'string') return [];
  const out = [];
  const re = /[^.!?\n]+(?:[.!?]+|(?=\n)|$)/g;
  let m;
  while ((m = re.exec(doc)) !== null) {
    let s = m[0];
    let at = m.index;
    const lead = s.match(/^[\s#>*\-|]+/);
    if (lead) {
      at += lead[0].length;
      s = s.slice(lead[0].length);
    }
    s = s.replace(/\s+$/, '');
    if (s.length < 12) continue;
    const start = utf8(doc.slice(0, at)).length;
    out.push({ text: s, start, end: start + utf8(s).length });
  }
  return out;
}

// True when [start, end) is exactly one whole sentence of `doc`: it starts where a sentence starts and ends
// where that same sentence ends.
export function isWholeSentence(doc, start, end) {
  return sentences(doc).some((s) => s.start === start && s.end === end);
}

function isIndex(n) {
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
}

// Join byte ranges with single spaces, exactly as the gate does on-chain.
export function joinSpans(spans) {
  let total = 0;
  for (let i = 0; i < spans.length; i++) total += spans[i].length + (i > 0 ? 1 : 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (let i = 0; i < spans.length; i++) {
    if (i > 0) {
      out[at] = 32;
      at += 1;
    }
    out.set(spans[i], at);
    at += spans[i].length;
  }
  return out;
}

// The first exact occurrence of `phrase` in `doc`, as byte offsets, or null. This is all a copy-only
// reader is allowed to do: find words that are really there.
export function locate(doc, phrase) {
  if (typeof doc !== 'string' || typeof phrase !== 'string' || phrase.length === 0) return null;
  const at = doc.indexOf(phrase);
  if (at < 0) return null;
  const start = utf8(doc.slice(0, at)).length;
  return { start, end: start + utf8(phrase).length };
}

function fail(reason, extra) {
  return { verdict: 'FAIL', response: 0, pass: false, reason, ...extra };
}

// input: { question: string, sources: string[], deliverable: { answer: string, claims: [{doc,start,end}] } }
export function verifyDeliverable(input, opts) {
  try {
    const minCoverage = opts && typeof opts.minCoverage === 'number' ? opts.minCoverage : DEFAULT_MIN_COVERAGE;
    if (!input || typeof input !== 'object') return fail('malformed: no input');
    const { question, sources, deliverable } = input;
    if (typeof question !== 'string' || question.length === 0) return fail('malformed: no question');
    if (!Array.isArray(sources) || sources.length === 0) return fail('malformed: no sources');
    if (sources.length > MAX_DOCS) return fail('too many sources');
    for (const s of sources) {
      if (typeof s !== 'string') return fail('malformed: a source is not text');
    }
    if (!deliverable || typeof deliverable !== 'object') return fail('malformed: no deliverable');
    const { answer, claims } = deliverable;
    if (typeof answer !== 'string') return fail('malformed: no answer');
    if (!Array.isArray(claims)) return fail('malformed: claims is not a list');
    if (claims.length === 0) {
      return { verdict: 'REFUSE', response: 0, pass: false, reason: 'no claim: the worker refused, nothing grounded to pay for', claims: [] };
    }
    if (claims.length > MAX_CLAIMS) return fail('too many claims');

    const docs = sources.map(utf8);
    const spans = [];
    const checked = [];
    for (let i = 0; i < claims.length; i++) {
      const c = claims[i];
      if (!c || typeof c !== 'object' || !isIndex(c.doc) || !isIndex(c.start) || !isIndex(c.end)) {
        return fail(`claim ${i}: malformed`, { claims: checked });
      }
      if (c.doc >= docs.length) return fail(`claim ${i}: no such source`, { claims: checked });
      if (c.start >= c.end) return fail(`claim ${i}: empty or reversed range`, { claims: checked });
      if (c.end > docs[c.doc].length) return fail(`claim ${i}: range runs past the end of source ${c.doc}`, { claims: checked });
      const span = docs[c.doc].subarray(c.start, c.end);
      spans.push(span);
      checked.push({ index: i, doc: c.doc, start: c.start, end: c.end, quote: dec.decode(span) });
    }

    const rebuilt = joinSpans(spans);
    if (!bytesEqual(rebuilt, utf8(answer))) {
      return fail('not verbatim: the answer is not the cited words', { claims: checked, rebuilt: dec.decode(rebuilt) });
    }

    for (const c of checked) {
      if (!isWholeSentence(sources[c.doc], c.start, c.end)) {
        return fail(`claim ${c.index}: not a whole sentence: a claim must start where a sentence of source ${c.doc} starts and end where it ends`,
          { claims: checked });
      }
    }

    const cov = coverage(question, answer);
    if (cov < minCoverage) {
      return fail(`off the question: the copied words cover ${Math.round(cov * 100)}% of the question's terms (needs ${Math.round(minCoverage * 100)}%)`,
        { claims: checked, coverage: cov });
    }
    return { verdict: 'PASS', response: 100, pass: true, reason: `every claimed span is a whole sentence copied word for word from its source, and the answer holds ${Math.round(cov * 100)}% of the question's key terms`, claims: checked, coverage: cov };
  } catch {
    return fail('malformed: unreadable input');
  }
}
