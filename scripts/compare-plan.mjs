// Read-only batch integration. A signed plan is NOT a settlement confirmation.
import { open } from 'node:fs/promises';
import { inspectSignedBill } from '../src/plan-review.mjs';
import { isPublicAccount } from '../src/public-account.mjs';

const use = 'node scripts/compare-plan.mjs BUNDLE.json BUYER_G PROVIDER_G INVOICES.csv';
async function input(path, max) {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || !info.size || info.size > max) throw Error('size');
    const bytes = await file.readFile();
    if (bytes.length !== info.size) throw Error('changed');
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (!text.trim()) throw Error('empty');
    return text;
  } finally { await file.close(); }
}
const args = process.argv.slice(2);
const [bundle, buyer, provider, invoices] = args;
if (args.length === 1 && bundle === '--help') {
  console.log(use + '\nOffline Testnet plan only. Exit 0 match, 2 review, 1 invalid input or proof.');
} else if (args.length !== 4 || !isPublicAccount(buyer) || !isPublicAccount(provider)) {
  console.error(use + '\nSupply two independently trusted public G accounts.');
  process.exitCode = 1;
} else {
  try {
    const data = JSON.parse(await input(bundle, 1024 * 1024));
    const csv = await input(invoices, 128 * 1024);
    const report = await inspectSignedBill(data, buyer, provider, csv);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.invoice.needsReview ? 2 : 0;
  } catch {
    console.error('Not verified. Check v2 bundle, trusted accounts and invoice CSV. No payment or live query.');
    process.exitCode = 1;
  }
}
