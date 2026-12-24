import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { exampleCases } from '../src/inspect.mjs';
import { fields, parseClaims } from '../src/claims.mjs';

const path = file => new URL('../' + file, import.meta.url);
const text = async file => (await readFile(path(file), 'utf8')).replace(/\r\n/g, '\n').trim();

// Build from the verified payment fixtures, not pre-computed UI outcomes.
async function fixtures() {
  const [{ repeat, separate }, csv, archive] = await Promise.all([
    exampleCases(), text('examples/inspect-repeat.csv'), text('evidence/v2-results.json'),
  ]);
  const tx = JSON.parse(archive).records.close;
  const [primary] = repeat.refs;
  const other = separate.refs.find(r => r.hash !== primary.hash);
  if (!other || !tx.successful || tx.hash !== primary.hash || tx.ledger !== primary.ledger ||
      csv !== repeat.csv.trim()) throw new Error('Invoice examples and payment archive disagree.');
  const invoices = Map.groupBy(parseClaims(csv), item => item.invoice);
  const lines = csv.split('\n');
  const samples = Array.from(invoices.values(), rows =>
    [fields.join(','), ...rows.map(item => lines[item.row - 1])].join('\n'));
  if (samples.length !== 2) throw new Error('The guided exercise needs two sample invoices.');
  return { snapshots: [primary, other], samples, date: tx.created_at, pin: primary.payments[0].to };
}

export async function buildDesk() {
  const desk = file => text('public/desk/' + file);
  const [layout, css, art, demo, modules, views] = await Promise.all([
    desk('layout.html'), desk('style.css'), desk('art.svg'), fixtures(),
    Promise.all(['accounting', 'claims', 'intake'].map(name => text(`src/${name}.mjs`))),
    Promise.all(['app', 'report', 'intake', 'editor', 'lookup', 'controls'].map(name => desk(name + '.js'))),
  ]);
  // Exactly the same pure modules as the CLI/tests. No CDN, bundler or runtime install.
  const core = modules.map(m => m.replace(/^import .*?;$/gm, '').replace(/^export /gm, ''));
  const data = JSON.stringify(demo).replaceAll('<', '\\u003c');
  const script = ["'use strict';", ...core, `const demo=${data};`, ...views, ''].join('\n');
  if (/<\/script/i.test(script)) throw new Error('Unsafe inline script boundary.');
  const hash = createHash('sha256').update(script).digest('base64');
  const values = { CSP: hash, STYLE: css, ART: art, SCRIPT: script };
  return layout.replace(/%%(CSP|STYLE|ART|SCRIPT)%%/g, (_, key) => values[key]) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const page = await buildDesk();
  if (process.argv[2] === '--check') {
    if (await text('review.html') !== page.trim()) throw new Error('Run npm run build:desk.');
  } else await writeFile(path('review.html'), page);
  console.log(`Review Desk: ${Buffer.byteLength(page)} bytes.`);
}
