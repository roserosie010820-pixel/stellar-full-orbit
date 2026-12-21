import {readFile, stat} from 'node:fs/promises';
import {auditBatch} from '../src/batch.mjs';
import {readJson} from '../src/usage.mjs';

// Only a human at launch selects files. Never follow a path inside a document.
export async function readBatch(paths, options = {}) {
  if (!paths.length || paths.length > 44) throw new Error('Use proof.json ... and invoice.csv ...');
  const proofs = [], invoices = [];
  for (const path of paths) {
    if (/\.json$/i.test(path)) proofs.push(await readJson(path, 580000));
    else if (/\.csv$/i.test(path)) {
      const info = await stat(path);
      if (!info.isFile() || info.size > 16384) throw new Error('Use CSV files up to 16 KiB.');
      invoices.push(new TextDecoder('utf-8',{fatal:true, ignoreBOM:true}).decode(await readFile(path)));
    } else throw new Error('Use proof JSONs and invoice CSVs.');
  }
  return auditBatch({proofs, invoices, ...options});
}
