// reader.mjs — the worker's copy-only reader, as a pure kernel (no I/O, no deps, never throws).
//
// Given a question and source documents, it picks the single sentence that best covers the question's
// content terms and COPIES it, with its byte offsets. It cannot write a word that is not in a source:
// the deliverable it returns is, by construction, made of cited spans. Ties go to the earlier document,
// then the earlier sentence, so the same input always gives the same deliverable.
// It skips what the verifier would refuse whatever the question: a heading, a question (on an FAQ page the
// question line holds every question term, and copying it would only repeat the question), and a sentence
// whose key terms are all the question's own (an echo).
// If no other sentence shares a content term with the question, it refuses (no claims).

// The sentence rule lives in the verifier, not here: the reader copies exactly the spans the verifier accepts
// as whole sentences, and the worker's module never gets to define what the verifier will accept.
import { terms, sentences, echoes } from './verify.mjs';

export function readAnswer(question, sources) {
  try {
    // No question terms means no sentence can score a hit, so it falls through to the refusal below.
    // A non-array `sources` has no .entries() and lands in the catch. Neither needs its own guard.
    const q = terms(question);
    let best = null;
    for (const [d, doc] of sources.entries()) {
      for (const s of sentences(doc)) {
        if (s.kind !== 'statement') continue;
        if (echoes(question, s.text)) continue;
        const have = new Set(terms(s.text));
        let hit = 0;
        for (const t of q) {
          if (have.has(t)) hit += 1;
        }
        if (hit > 0 && (best === null || hit > best.hit)) best = { hit, doc: d, s };
      }
    }
    if (best === null) return { answer: '', claims: [], score: 0 };
    return {
      answer: best.s.text,
      claims: [{ doc: best.doc, start: best.s.start, end: best.s.end }],
      score: best.hit / q.length,
    };
  } catch {
    return { answer: '', claims: [], score: 0 };
  }
}
