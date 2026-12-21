import {readBatch} from './read-batch.mjs';
import {batchCsv} from '../src/batch.mjs';
import {readJson} from '../src/usage.mjs';

try {
  const paths = [], excluded = [];
  let csv = false, replay;
  const args = process.argv.slice(2);
  while (args.length) {
    const arg = args.shift();
    if (arg === '--csv' && !csv) csv = true;
    else if (arg === '--exclude' && args.length) excluded.push(args.shift());
    else if (arg === '--check' && args.length && replay === undefined) replay = await readJson(args.shift(), 500000);
    else if (arg.startsWith('--')) throw new Error('Use [--csv] [--exclude fileID ... | --check review.json] proof.json ... invoice.csv ...');
    else paths.push(arg);
  }
  const report = await readBatch(paths, {excluded, replay});
  process.stdout.write(csv ? batchCsv(report) : JSON.stringify(report, null, 2)+'\n');
  if (replay !== undefined) console.error('Replay matched. This is not proof of reviewer identity, authorization or settlement.');
  if (!report.summary.matches) process.exitCode = 2;
} catch (e) { console.error(e.code ? 'Unable to read batch input.' : e.message); process.exitCode = 1; }
