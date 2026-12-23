import { readFile } from 'node:fs/promises';
import { auditBatch } from '../src/batch.mjs';

const read = relative => readFile(new URL(relative, import.meta.url), 'utf8');

export async function sampleAudit() {
  const [proof, first, second] = await Promise.all([
    read('../evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json').then(JSON.parse),
    read('../examples/checks.csv'),
    read('../examples/checks-again.csv'),
  ]);
  const report = auditBatch({ proofs: [proof], invoices: [first, second] });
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