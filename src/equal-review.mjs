// Synthetic training input only: retain the three real payment ordinals. The
// revised second invoice is a control, not a statement from a real issuer.
import { combineInvoices } from './intake.mjs';
import { compareClaims, parseClaims } from './claims.mjs';
import { makeQuestion, makeReply, openQuestion, reviewReply } from './correction.mjs';

export function equalInputs(samples) {
  const pick = (csv, ops) => {
    const lines = csv.split('\n');
    return [lines[0], ...parseClaims(csv).filter(r=>ops.includes(r.op)).map(r=>lines[r.row-1])].join('\n');
  };
  const first = pick(samples[0], [1,2]);
  const second = pick(samples[1], [1,2]);
  const corrected = pick(samples[1], [3]);
  return {csv:combineInvoices([first,second]), corrected,
    fixed:combineInvoices([first,corrected]), invoice:parseClaims(second)[0].invoice};
}

// Preview by exercising the same question, reply and recalculation as a file
// exchange. Operate on a copy. Never auto-correct an uploaded or edited bill.
export async function previewEqualReply(a, samples) {
  const {csv, corrected, fixed, invoice} = equalInputs(samples);
  if (!a.synthetic || !a.exerciseOnly || a.csv !== csv || a.steps.length || a.pending || a.closed)
    throw Error('Only the untouched practice case can simulate a reply.');
  const before = compareClaims(a.refs, csv, a.pin, true);
  if (before.summary.reused !== 2 || before.coverage.uncovered.length !== 1)
    throw Error('Unexpected example references.');
  const question = await makeQuestion(a, invoice, 'reuse');
  const waiting = await openQuestion(a,question);
  const reply = await makeReply(question,corrected);
  const result = reviewReply(waiting,JSON.stringify(reply));
  if (result.next.csv !== fixed || result.next.result.needsReview)
    throw Error('Unexpected corrected example.');
  return result;
}
