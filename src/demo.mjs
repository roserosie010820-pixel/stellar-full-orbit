import { readFile } from 'node:fs/promises';
import { correctedProof } from './receipt.mjs';
import { readBundle } from './workspace.mjs';

const proof = new URL('../evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json', import.meta.url);
export const examples = ['overbill', 'equal-total', 'corrected'];
export const demoProof = () => readBundle(proof);

export async function demoInvoice(name) {
  if (!examples.includes(name)) throw new Error('Choose a bundled invoice example.');
  const csv = await readFile(new URL(`../examples/${name}.csv`, import.meta.url), 'utf8');
  return { bundle: await demoProof(), csv };
}

export const batchExamples = new Map([
  ['reissue', ['corrected', 'reissued']],
  ['offset', ['checks', 'checks-again']],
  ['partial', ['corrected', 'ranking']],
  ['split', ['checks', 'ranking']],
  ['repeat', ['v2-corrected', 'v2-reissued']],
  ['first', ['v2-corrected']],
  ['later', ['v2-reissued']],
  ['separate', ['corrected', 'v2-corrected']],
]);

export async function demoBatch(name) {
  const files = batchExamples.get(name);
  if (!files) throw new Error('Choose a bundled batch example.');
  const invoices = await Promise.all(files.map(id => readFile(new URL(`../examples/${id}.csv`, import.meta.url), 'utf8')));
  const proofs = files[0].startsWith('v2-') ? [await correctedProof()] : [await demoProof()];
  if (name === 'separate') proofs.push(await correctedProof());
  return {proofs, invoices, names:files.map(f => `${f}.csv`)};
}
