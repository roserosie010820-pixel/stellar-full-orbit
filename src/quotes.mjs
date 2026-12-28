import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { calculateWork, validId } from './tariff.mjs';
export { prices, sample, validId } from './tariff.mjs';

export function analyze(csv, cap, id = randomUUID(), onComplete) {
  const report = calculateWork(csv, cap, id, digest, onComplete);
  return { report, fingerprint: digest(report) };
}

// Only hash objects constructed here, never input-dependent JSON key order.
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function replay({ report, fingerprint }) {
  if (!validId(report?.id)) throw new Error('Missing work order ID.');
  const expected = analyze(report.csv, report.cap, report.id);
  if (expected.fingerprint !== fingerprint || !isDeepStrictEqual(report, expected.report)) {
    throw new Error('Report mismatch: source, results, budget or fees have changed.');
  }
  return expected;
}
