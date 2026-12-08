// verify.mjs — the DocDec verifier rule for a deliverable, as a pure kernel (no I/O, no deps, never throws).
//
// A deliverable is an answer plus claims. Each claim cites a byte range [start, end) of one source document.
// PASS needs all of:
//   1. at least one claim (an empty answer is a REFUSAL: honest, but nothing to pay for),
//   2. every claim inside its document, ranges well-formed, at most MAX_CLAIMS claims and MAX_DOCS documents,
//   3. VERBATIM: the answer is exactly the cited byte ranges joined by single spaces (the reader may only copy),
//   4. WHOLE SENTENCES: each cited range is one whole sentence of its document, by the sentence rule below
//      (the same one the copy-only reader uses), so a few keywords lifted out of a sentence cannot pass,
//   5. STATEMENTS: no cited sentence is a markdown heading or a question (a line ending in '?'): a title or
//      a question asserts nothing, so it cannot be the answer,
//   6. ON-QUESTION: the copied words cover at least `minCoverage` of the question's content terms,
//   7. NOT AN ECHO: the answer has at least one key term the question does not have; an answer whose key
//      terms all come from the question only repeats it.
// Rules 1 to 3 are the same rules FulfilmentGate re-runs on-chain before it releases money. Rules 4 to 7 are
// the verifier's judgement, which the chain does not re-run; the verifier signs it into the ERC-8004
// Validation Registry and the gate waits for that signature.
// What this does NOT prove: rules 6 and 7 count key terms, nothing more. It is not a check that the answer is
// right or complete. The verifier sees only the cited sentences, not the text after them, so a worker can
// cite a true sentence and leave out the next one that withdraws or limits it (cherry-picking). A yes/no
// question answered by a sentence that only restates it is refused as an echo, even when it is a fair answer.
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
  { id: 'statement', chain: false, text: 'no claimed sentence is a heading or a question: those assert nothing' },
  { id: 'on-question', chain: false, text: "at least half the question's key terms appear in the answer" },
  { id: 'not-an-echo', chain: false, text: 'the answer holds at least one key term the question does not, so it is more than the question repeated' },
];
export const NOT_PROVEN = 'key-term counts are not a check that the answer is right; the verifier sees the cited sentence, not the text after it, so a true sentence whose next sentence withdraws or limits it still passes (cherry-picking)';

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

// A line that starts a markdown structure: a heading, a quote, a table row, a code fence, a list item.
const STRUCTURE = /^\s*(?:[#>|]|```|[*+-]\s|\d+[.)]\s)/;
const HEADING = /^\s*#/;
const FENCE = /^\s*```/;
// Words that end in a '.' without ending the sentence (lowercase, the dot dropped). A one-letter word
// (e.g., i.e., U.S., Plan B.) never ends a sentence either.
const ABBREV = new Set('mr mrs ms dr prof sr jr st vs etc inc ltd co corp no fig cf approx al'.split(' '));

// The doc with every soft line break turned into a space, same length, so offsets stay put. A line break is
// soft when it sits inside a paragraph: not before a blank line, not after a heading, not before a line that
// starts a markdown structure, and not at or inside a code fence. Every other line break ends a sentence.
function joinSoftBreaks(doc) {
  const lines = doc.split('\n');
  let fence = false;
  let out = lines[0];
  for (const [k, line] of lines.slice(1).entries()) {
    const prev = lines[k];
    if (FENCE.test(prev)) fence = !fence;
    let soft = !fence;
    if (FENCE.test(prev)) soft = false;
    if (HEADING.test(prev)) soft = false;
    if (STRUCTURE.test(line)) soft = false;
    if (!/\S/.test(line)) soft = false;
    out += (soft ? ' ' : '\n') + line;
  }
  return out;
}

// True when the '.' at t[i] ends an abbreviation or a one-letter word, so it does not end the sentence.
function abbreviation(t, i) {
  const word = t.slice(0, i).match(/[a-z]*$/i)[0].toLowerCase();
  return word.length === 1 || ABBREV.has(word);
}

// Sentences of `doc` as { text, start, end, kind } with BYTE offsets. A sentence ends at a run of . ! ? that
// is followed by whitespace or the end of the text (so 3.5, 1.2.3 and file.json do not end one), unless the
// run starts with a '.' after an abbreviation or a one-letter word; or at a line break that is not soft (see
// joinSoftBreaks: a blank line or a markdown structure ends a sentence, a single line break inside a
// paragraph is a space). Leading whitespace and markdown list/heading markers are trimmed off the span, never
// rewritten. Spans shorter than 12 characters are fragments, not sentences. kind is 'heading' for a markdown
// heading line, 'question' for a sentence ending in '?', else 'statement'; only a statement can be an answer.
// The reader copies only these spans, and the verifier accepts only these spans, so the two can never
// disagree about what a sentence is.
export function sentences(doc) {
  if (typeof doc !== 'string') return [];
  const t = joinSoftBreaks(doc);
  const out = [];
  const push = (from, to) => {
    let s = doc.slice(from, to);
    let at = from;
    const lead = s.match(/^[\s#>*\-|]+/);
    if (lead) {
      at += lead[0].length;
      s = s.slice(lead[0].length);
    }
    s = s.replace(/\s+$/, '');
    if (s.length < 12) return;
    const start = utf8(doc.slice(0, at)).length;
    let kind = 'statement';
    if (s.endsWith('?')) kind = 'question';
    if (HEADING.test(t.slice(t.lastIndexOf('\n', at) + 1))) kind = 'heading';
    out.push({ text: s, start, end: start + utf8(s).length, kind });
  };
  let from = 0;
  for (const m of t.matchAll(/\n|[.!?]+/g)) {
    if (m[0] === '\n') {
      push(from, m.index);
      from = m.index;
      continue;
    }
    const end = m.index + m[0].length;
    // a stop run ends a sentence only when whitespace follows it. Past the end, t[end] is undefined and
    // tests false: the last piece is pushed after the loop.
    if (!/\s/.test(t[end])) continue;
    if (m[0][0] === '.' && abbreviation(t, m.index)) continue;
    push(from, end);
    from = end;
  }
  push(from, t.length);
  return out;
}

// True when the answer only repeats the question: every key term of the answer is one of the question's.
export function echoes(question, answer) {
  const q = new Set(terms(question));
  return terms(answer).every((x) => q.has(x));
}

// The whole sentence of `doc` that is exactly [start, end), or null: it starts where a sentence starts and
// ends where that same sentence ends.
export function sentenceAt(doc, start, end) {
  return sentences(doc).find((s) => s.start === start && s.end === end) || null;
}

export function isWholeSentence(doc, start, end) {
  return sentenceAt(doc, start, end) !== null;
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
      const s = sentenceAt(sources[c.doc], c.start, c.end);
      if (s === null) {
        return fail(`claim ${c.index}: not a whole sentence: a claim must start where a sentence of source ${c.doc} starts and end where it ends`,
          { claims: checked });
      }
      if (s.kind === 'heading') return fail(`claim ${c.index}: a heading is not an answer: it names a topic and asserts nothing`, { claims: checked });
      if (s.kind === 'question') return fail(`claim ${c.index}: a question is not an answer: it asks and asserts nothing`, { claims: checked });
    }

    const cov = coverage(question, answer);
    if (cov < minCoverage) {
      return fail(`off the question: the copied words cover ${Math.round(cov * 100)}% of the question's terms (needs ${Math.round(minCoverage * 100)}%)`,
        { claims: checked, coverage: cov });
    }
    if (echoes(question, answer)) {
      return fail("echoes the question: every key term of the answer is already in the question, so it only repeats it",
        { claims: checked, coverage: cov });
    }
    return { verdict: 'PASS', response: 100, pass: true, reason: `every claimed span is a whole sentence copied word for word from its source, and the answer holds ${Math.round(cov * 100)}% of the question's key terms`, claims: checked, coverage: cov };
  } catch {
    return fail('malformed: unreadable input');
  }
}
