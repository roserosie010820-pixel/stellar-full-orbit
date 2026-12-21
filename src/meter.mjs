import { Keypair } from '@stellar/stellar-sdk/base';
import { isDeepStrictEqual } from 'node:util';
import { analyze, digest, replay } from './quotes.mjs';
import { parseXlm, formatXlm } from './accounting.mjs';
import { matchLines } from './match.mjs';

// Use arrays of validated primitives for stable SEP-53 message bytes, independent
// of object key order. A replacement commits to the prior signed statement.
export function statementText(baseHash, provider, events, previous, charges) {
  return JSON.stringify(['orbitpact-usage/1', 'Stellar Testnet', provider, baseHash,
    events.map(e => [e.id, e.outputHash]), previous,
    charges.map(c => [c.eventId, c.amount])]);
}

export const statementId = (text, signature) => digest(['orbitpact-approval/2', text, signature]);
export const eventId = (order, tool) => `${order}/${tool}`;

function exactKeys(obj, keys) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
}

function inspectMeter(base, meter) {
  if (!exactKeys(meter, ['provider', 'events', 'statements', 'active'])) throw new Error('Missing provider evidence.');
  const { report } = base;
  const { provider, events, statements, active } = meter;
  if (typeof provider !== 'string' || !/^G[A-Z2-7]{55}$/.test(provider)) throw new Error('Invalid provider address.');
  const key = Keypair.fromPublicKey(provider);
  const prefix = `${report.id}/`;
  const done = report.calls.filter(c => c.status === 'done');
  const expected = done.map(c => ({ id: eventId(report.id, c.tool), outputHash: c.outputHash }));
  if (!isDeepStrictEqual(events, expected)) throw new Error('Usage events differ from the completed work.');
  if (!Array.isArray(statements) || ![1, 2].includes(statements.length) ||
      !Number.isInteger(active) || active < 0 || active >= statements.length) throw new Error('Invalid bill revision.');
  const items = done.map(c => ({ tool: c.tool, amount: parseXlm(c.price) }));
  let previous = null;
  const checked = statements.map(statement => {
    if (!exactKeys(statement, ['charges', 'signature'])) throw new Error('Malformed provider statement.');
    const { charges, signature } = statement;
    if (!Array.isArray(charges) || charges.length < 1 || charges.length > 80) throw new Error('Expected 1 to 80 charges.');
    const rows = charges.map((c, i) => {
      if (!exactKeys(c, ['eventId', 'amount']) || typeof c.eventId !== 'string' ||
          !c.eventId.startsWith(prefix) || !/^[a-z][a-z0-9_-]{0,31}$/.test(c.eventId.slice(prefix.length)) ||
          typeof c.amount !== 'string' || c.amount.length > 15 || formatXlm(parseXlm(c.amount)) !== c.amount) {
        throw new Error('Invalid charge or wrong order reference.');
      }
      return { row: i + 1, tool: c.eventId.slice(prefix.length), amount: parseXlm(c.amount) };
    });
    const text = statementText(base.fingerprint, provider, events, previous, charges);
    if (typeof signature !== 'string' || signature.length !== 88 ||
        Buffer.from(signature, 'base64').toString('base64') !== signature ||
        !key.verifyMessage(text, Buffer.from(signature, 'base64'))) throw new Error('Invalid provider signature.');
    previous = statementId(text, signature);
    const { lines, ...totals } = matchLines(items, rows, report.calls);
    return { ...totals, fingerprint: previous, lines: lines.map(({ operation, ...line }) => line) };
  });
  if (checked.length === 2 && (checked[0].matches || !checked[1].matches)) throw new Error('Invalid replacement bill.');
  return { ...checked[active], provider, reportHash: base.fingerprint, eventCount: events.length,
    revision: active + 1, expected: report.due, canCorrect: active === 0 && checked.length === 2,
    ...(active === 1 ? { original: checked[0] } : {}) };
}

// The buyer computes the report from its own request. Never take an analysis,
// a settlement plan, or even the active revision from provider stdout.
export function attachMeter(base, response, pinnedProvider) {
  if (!exactKeys(response, ['provider', 'events', 'statements'])) throw new Error('Unexpected provider response.');
  if (pinnedProvider !== undefined && response.provider !== pinnedProvider) throw new Error('Provider does not match the expected public key.');
  const meter = { ...response, active: 0 };
  return { report: base.report, fingerprint: inspectMeter(base, meter).fingerprint, meter };
}

export function inspectAnalysis(analysis) {
  if (!Object.hasOwn(analysis, 'meter')) return { analysis: replay(analysis) };
  const { report, meter } = analysis;
  if (!report?.id) throw new Error('Invalid order ID.');
  const base = analyze(report.csv, report.cap, report.id);
  if (!isDeepStrictEqual(report, base.report)) throw new Error('Report mismatch: inputs, outputs or rates have changed.');
  const gate = inspectMeter(base, meter);
  if (analysis.fingerprint !== gate.fingerprint) throw new Error('Approval fingerprint mismatch.');
  return { analysis: { report: base.report, fingerprint: gate.fingerprint, meter }, gate };
}

export function correctedAnalysis(analysis) {
  const { gate } = inspectAnalysis(analysis);
  if (!gate?.canCorrect) throw new Error('No pending correction for this bill.');
  const base = { report: analysis.report, fingerprint: gate.reportHash };
  const meter = { ...analysis.meter, active: 1 };
  return { report: base.report, fingerprint: inspectMeter(base, meter).fingerprint, meter };
}

export function assertPayable(gate, provider) {
  if (!gate) return; // A historical v1 transaction has no usage signature.
  if (!gate.matches) throw new Error('Payment on hold: the provider bill does not match completed work.');
  if (provider !== gate.provider) throw new Error('Payment recipient must match the provider signature.');
}
