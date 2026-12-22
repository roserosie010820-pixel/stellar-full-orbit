// Check an exported snapshot without importing decisions or changing local state.
import {readBatch} from './read-batch.mjs';
import {readJson} from '../src/usage.mjs';
import {compareRegister} from '../src/register.mjs';

try {
  const args = process.argv.slice(2);
  const options = {};
  if (args[0] === '--check') {
    args.shift();
    options.replay = await readJson(args.shift(),500000);
  }
  if (args.length < 3) throw new Error('Use [--check review.json] register.json proof.json ... invoice.csv ...');
  const snapshot = await readJson(args.shift(),1500000);
  const result = compareRegister(snapshot,await readBatch(args,options));
  console.log(JSON.stringify(result,null,2));
  if (!result.canRecord) process.exitCode = 2;
} catch (e) { console.error(e.code ? 'Unable to read the register or batch inputs.' : e.message); process.exitCode = 1; }
