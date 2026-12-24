import { auditBatch } from '../src/batch.mjs';
import { demoBatch } from '../src/demo.mjs';

export async function sampleAudit() {
  return auditResult(auditBatch(await demoBatch('offset')));
}

// Only this summary was signed, not the CSV bytes or the local review ID.
export function auditResult(report) {
  return {
    schema: 'orbitpact-mpp-audit/1',
    synthetic: true,
    network: 'Stellar Testnet',
    authorization: false,
    summary: {
      matches: report.summary.matches,
      billedXlm: report.summary.billed,
      signedXlm: report.summary.signed,
      excessXlm: report.summary.excess,
      shortfallXlm: report.summary.shortfall,
      overlappingOperations: report.summary.overlaps,
      exceptions: report.summary.exceptions,
    },
  };
}