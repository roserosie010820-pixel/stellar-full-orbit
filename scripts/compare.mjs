// Controlled comparison, not customer data. Construct the known overlaps from
// subset membership BEFORE calling the auditor. One unordered pair per case.
import {pathToFileURL} from 'node:url';
import {auditBatch} from '../src/batch.mjs';
import {parseXlm} from '../src/accounting.mjs';
import {demoInvoice} from '../src/demo.mjs';

export async function compareRules() {
  const {bundle,csv} = await demoInvoice('corrected');
  const [header,...lines] = csv.trimEnd().split(/\r?\n/);
  if (lines.length !== 3 || new Set(lines.map(row => row.split(',')[2])).size !== 3) {
    throw new Error('This comparison needs the three different lines of the public corrected bill.');
  }
  const subsets = [];
  for (let mask=1; mask<8; mask++) {
    const rows = lines.filter((row,i) => mask & (1<<i));
    // No proof or trusted key is given to the spreadsheet-style rule.
    const columns = rows.map(row => row.split(',').slice(0,3).join(','));
    subsets.push({mask, columns, close:rows[0].split(',')[0], text:[header,...rows].join('\n')+'\n',
      total:rows.reduce((n,row) => n + parseXlm(row.split(',')[3]),0n)});
  }
  const rules = Object.fromEntries(['identical_bytes','same_close','total_above_signed','total_differs','group_csv_fields','operation_overlap'].map(name =>
    [name,{flaggedOverlap:0, missedOverlap:0, falseAlarm:0, correctlyClear:0}]));
  const cases = [];
  const signed = parseXlm(bundle.analysis.report.due);
  for (const first of subsets) for (const second of subsets) {
    if (first.mask > second.mask) continue;
    const expected = (first.mask & second.mask) !== 0;
    const report = auditBatch({proofs:[bundle],invoices:[first.text,second.text]});
    const flags = {identical_bytes:first.text === second.text, same_close:first.close === second.close,
      total_above_signed:first.total+second.total > signed, total_differs:first.total+second.total !== signed,
      group_csv_fields:first.columns.some(k => second.columns.includes(k)),
      operation_overlap:report.summary.overlaps > 0};
    for (const [name,flag] of Object.entries(flags)) {
      const column = expected ? (flag?'flaggedOverlap':'missedOverlap') : (flag?'falseAlarm':'correctlyClear');
      rules[name][column]++;
    }
    cases.push({a:first.mask, b:second.mask, expected, ...flags});
  }
  return {rules,cases};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await compareRules();
  console.log(JSON.stringify(result,null,2));
}
