// Clone-to-browser entry. Never run npm ci over an existing dependency tree
// and never forward CLI flags to the optional Testnet writer.
import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
if (process.argv.length !== 2) throw new Error('Usage: npm run demo (review mode only)');
if (!lstatSync(new URL('node_modules', root), { throwIfNoEntry: false })) {
  if (!process.env.npm_execpath) throw new Error('Use npm run demo in the repository root.');
  console.log('First run: installing locked dependencies without lifecycle scripts.');
  const ci = spawnSync(process.execPath, [process.env.npm_execpath, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: fileURLToPath(root), stdio: 'inherit', windowsHide: true });
  if (ci.status !== 0) throw new Error('Install failed. Check npm access or cache before retrying.');
}
if (!lstatSync(new URL('node_modules/@stellar/stellar-sdk/package.json', root), { throwIfNoEntry: false })) {
  throw new Error('Existing node_modules was left intact. Check dependencies or try a clean checkout.');
}
const { startReview } = await import('../server.mjs');
startReview();
