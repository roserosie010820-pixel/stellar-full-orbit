// A dispute is a reproducible description of the mismatches, not a buyer
// signature or permission to pay. No quote text, business names or outputs.
import { inspectAnalysis, correctedAnalysis } from './meter.mjs';

export function disputeNote(analysis) {
  const { gate } = inspectAnalysis(analysis);
  if (!gate || gate.matches || gate.revision !== 1) throw new Error('Expected a held original.');
  return formatDispute(analysis.report.id, gate.provider, gate.fingerprint, gate.lines);
}

export function formatDispute(order, provider, original, lines) {
  return {
    schema: 'orbitpact-dispute/1', order, provider, original, unit: 'test XLM', authorization: false,
    findings: lines.filter(line => line.reason !== 'match'),
  };
}

// Only append a statement to the *buyer's* saved original. The reply cannot
// choose the signer, job, events, active revision or original statement.
export function withProposal(analysis, statement) {
  const { gate } = inspectAnalysis(analysis);
  if (!gate || gate.matches || gate.canCorrect) throw new Error('Expected a held bill without a replacement.');
  const proposed = { ...analysis, meter: { ...analysis.meter, statements: [analysis.meter.statements[0], statement] } };
  correctedAnalysis(proposed); // Verify both signatures, predecessor and every new line. Do not activate v2.
  return proposed;
}
