import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { demoReceipt } from '../src/receipt.mjs';
import { replayMppProof } from '../src/mpp-proof.mjs';
import { statementText } from '../src/meter.mjs';
import { formatDispute } from '../src/dispute.mjs';
import { verifyDeskProof, verifyPortableAudit } from '../src/portable-usage.mjs';
import { exampleCases } from '../src/inspect.mjs';
import { fields, parseClaims } from '../src/claims.mjs';

const path = file => new URL('../' + file, import.meta.url);
const text = async file => (await readFile(path(file), 'utf8')).replace(/\r\n/g, '\n').trim();

// Build from the verified payment fixtures, not pre-computed UI outcomes.
export async function deskFixtures() {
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
  const {bundle,operations} = await demoReceipt();
  const {report,meter:{provider,events,statements}} = bundle.analysis;
  const {buyer,task} = bundle.plan.parties;
  const {records} = JSON.parse(archive);
  const phase = name => {
    const {hash,ledger,memo,created_at:at} = records[name];
    return {hash,ledger,at,approval:Buffer.from(memo,'base64').toString('hex')};
  };
  const trail = {
    order: {id:report.id,cap:report.cap,csv:report.csv}, response:{provider,events,statements},
    plan:bundle.plan, pin:provider, buyer, task, operations, open:phase('open'), close:phase('close'),
  };
  // The SDK checks result XDR and fees; the browser independently verifies the signed pair.
  const mpp = await replayMppProof();
  const {audit,attestation} = JSON.parse(await text('mpp-agent/evidence/mpp-payment-proof.json'));
  const paid = { audit,attestation,recipient:mpp.recipient,requestId:mpp.requestId,
    transactionHash:mpp.transactionHash,ledger:mpp.ledger,amountXlm:mpp.amountXlm };
  await verifyDeskProof(trail,primary);
  await verifyPortableAudit(paid);
  const fixture = async name => JSON.parse(await text('examples/'+name+'.json'));
  const kit = {order:await fixture('order'), original:await fixture('original-only'), reply:await fixture('reply')};
  return { kit, snapshots: [primary, other], samples, date: tx.created_at,
    pin: primary.payments[0].to, trail, paid, bundle };

}

export async function buildDesk() {
  const desk = file => text('public/desk/' + file);
  const [layout, css, work, planet, art, demo, modules, views] = await Promise.all([
    desk('layout.html'), desk('style.css'), Promise.all(['work','flow'].map(file=>desk(file+'.css'))),
    readFile(path('public/desk/orbit.webp'), 'base64'), desk('art.svg'), deskFixtures(),
    Promise.all(['accounting', 'public-account', 'claims', 'intake', 'review-case', 'correction', 'case-links', 'tariff', 'match', 'portable-plan', 'portable-usage', 'plan-review', 'equal-review'].map(name => text(`src/${name}.mjs`))),
    Promise.all(['app', 'report', 'intake', 'editor', 'lookup', 'case', 'note', 'flow', 'links', 'exchange', 'mapping', 'trail', 'usage', 'plan', 'equal', 'review-path', 'controls'].map(name => desk(name + '.js'))),
  ]);
  // Exactly the same pure modules as the CLI/tests. No CDN, bundler or runtime install.
  const core = modules.map(m => m.replace(/^import .*?;$/gm, '').replace(/^export /gm, ''));
  core.push(...[statementText,formatDispute].map(fn=>fn.toString().replaceAll('\r\n','\n')));
  const data = JSON.stringify(demo).replaceAll('<', '\\u003c');
  const script = ["'use strict';", ...core, `const demo=${data};`, ...views, ''].join('\n');
  if (/<\/script/i.test(script)) throw new Error('Unsafe inline script boundary.');
  const hash = createHash('sha256').update(script).digest('base64');
  const values = { CSP: hash, STYLE: css.replace('%%ORBIT%%', planet) + '\n' + work.join('\n'), ART: art, SCRIPT: script };
  return layout.replace(/%%(CSP|STYLE|ART|SCRIPT)%%/g, (_, key) => values[key]) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const page = await buildDesk();
  if (process.argv[2] === '--check') {
    if (await text('review.html') !== page.trim()) throw new Error('Run npm run build:desk.');
  } else await writeFile(path('review.html'), page);
  console.log(`Review Desk: ${Buffer.byteLength(page)} bytes.`);
}
