import { readBundle, saveJson, workspace } from '../src/workspace.mjs';
import { sample } from '../src/quotes.mjs';
import { verifyBundle } from '../src/pair.mjs';
import { verifyOnline } from '../src/stellar.mjs';
import { mkdir, readFile } from 'node:fs/promises';
import { reconcileInvoice } from '../src/invoice.mjs';
import { join } from 'node:path';

const [command, file, flag, option, ...rest] = process.argv.slice(2);
const run = workspace();
async function main() {
  if (rest.length || (option !== undefined && command !== 'audit')) throw new Error('Unexpected arguments.');
  if (command === 'audit') {
    if (!file || !flag || (option !== undefined && option !== '--online')) {
      throw new Error('Usage: node scripts/orbit.mjs audit <proof.json> <invoice.csv> [--online]');
    }
    const audit = await reconcileInvoice(await readBundle(file), await readFile(flag, 'utf8'), { online: option === '--online' });
    console.log(JSON.stringify(audit, null, 2));
    if (!audit.matches) process.exitCode = 2; // valid comparison, disputed line(s)
    return;
  }
  if (command === 'verify' && file && (!flag || flag === '--online')) {
    const bundle = await readBundle(file);
    const checks = flag ? await verifyOnline(bundle) : verifyBundle(bundle);
    console.log(JSON.stringify({ id: bundle.analysis.report.id, fingerprint: bundle.analysis.fingerprint, ...checks }, null, 2));
    if (!checks.online) console.log('Offline checks only. Ledger inclusion and actual fees were NOT checked.');
    return;
  }
  if (command !== 'testnet' || flag) throw new Error('Usage: node scripts/orbit.mjs testnet [order-id] | verify <bundle.json> [--online]');
  const bundle = file ? await run.get(file) : await run.create(sample, '0.40');
  const { report, fingerprint } = bundle.analysis;
  if (report.csv !== sample || report.cap !== '0.4') throw new Error('CLI only settles the public synthetic example.');
  console.log(JSON.stringify({ at: new Date(), network: 'Stellar Testnet', id: report.id, due: report.due, refund: report.refund,
    fingerprint, model: null, modelCalls: 0, usage: { inputTokens: 0, outputTokens: 0 } }));
  console.log(`Resume this order: node scripts/orbit.mjs testnet ${report.id}`);
  try {
    const paid = await run.pay(report.id, fingerprint);
    const verification = await verifyOnline(paid);
    const output = join('evidence', `${report.id}.json`);
    await mkdir('evidence', { recursive: true });
    await saveJson(output, paid);
    console.log(JSON.stringify({ output, open: paid.plan.open.hash, close: paid.plan.close.hash, ...verification }, null, 2));
  } catch (error) {
    const { plan } = await run.get(report.id);
    if (plan) console.log('Planned hashes (NOT confirmation):', plan.open.hash, plan.close.hash);
    throw error;
  }
}
try { await main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
