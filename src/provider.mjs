import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from './quotes.mjs';
import { attachMeter } from './meter.mjs';

const worker = fileURLToPath(new URL('../scripts/provider.mjs', import.meta.url));

function localTool(request) {
  // A fixed executable/entry point, no shell, no credentials or proxy settings
  // inherited from the buyer. This is process separation, not a security sandbox.
  return new Promise((resolve, reject) => {
    const env = {};
    for (const k of ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k];
    const child = execFile(process.execPath, [worker], { env, timeout: 12000, windowsHide: true, maxBuffer: 32768 }, (err, text) => {
      if (err) return reject(new Error('The local tool did not complete. No bill accepted.'));
      try { resolve(JSON.parse(text)); }
      catch { reject(new Error('Invalid tool response.')); }
    });
    child.stdin.on('error', () => reject(new Error('Cannot send this order to the local tool.')));
    child.stdin.end(JSON.stringify(request));
  });
}

export async function meteredOrder(csv, cap, id, scenario = 'clean') {
  if (!['clean', 'offset', 'retry'].includes(scenario)) throw new Error('Choose a valid provider mode.');
  const base = analyze(csv, cap, id);
  const response = await localTool({ csv, cap: base.report.cap, id: base.report.id, scenario });
  return { schema: 'orbitpact-bundle/2', analysis: attachMeter(base, response) };
}
