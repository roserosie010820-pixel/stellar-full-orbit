// Offline adapter for a buyer-owned request and a separately issued response.
import { readFile, stat } from 'node:fs/promises';
import { withProposal, disputeNote } from './dispute.mjs';
import { analyze, validId } from './quotes.mjs';
import { attachMeter, correctedAnalysis, inspectAnalysis } from './meter.mjs';

export async function readJson(path, limit) {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) throw new Error('Invalid input size or type.');
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path))); }
  catch { throw new Error('Expected UTF-8 JSON.'); }
}

export function auditUsage(order, response, provider, correction = false, reply) {
  if (!validId(order?.id) || typeof provider !== 'string') throw new Error('Supply the buyer request and a trusted public key.');
  const base = analyze(order.csv, order.cap, order.id);
  const first = attachMeter(base, response, provider);
  if (reply !== undefined && correction) throw new Error('Choose one source for the correction.');
  const candidate = reply === undefined ? first : withProposal(first, reply);
  const review = correction || reply !== undefined ? correctedAnalysis(candidate) : first;
  const { gate } = inspectAnalysis(review);
  return { ...gate, signedPlan: false, online: false, authorization: false,
    ...(!gate.matches ? { dispute: disputeNote(first) } : {}) };
}
