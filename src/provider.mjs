import { execFile, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze, sample } from './quotes.mjs';
import { attachMeter } from './meter.mjs';

const worker = fileURLToPath(new URL('../scripts/provider.mjs', import.meta.url));

function workerEnv() {
  const env = {};
  for (const k of ['SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) if (process.env[k]) env[k] = process.env[k];
  return env;
}

function localTool(request) {
  // A fixed executable/entry point, no shell, no credentials or proxy settings
  // inherited from the buyer. This is process separation, not a security sandbox.
  return new Promise((resolve, reject) => {
    const env = workerEnv();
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

// A short-lived, local provider for the guided synthetic example. The worker
// retains its signing identity solely in memory, never in buyer order storage.
export async function beginExchange(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid dispute input.');
  const custom = Object.keys(input).length > 0;
  if (custom && (typeof input.csv !== 'string' || typeof input.cap !== 'string' ||
      Object.keys(input).some(k => !['csv','cap'].includes(k)))) {
    throw new Error('Provide only your quote CSV and cap.');
  }
  const base = custom ? analyze(input.csv,input.cap) : analyze(sample,'0.4');
  if (base.report.calls.filter(c => c.status === 'done').length < 2) {
    throw new Error('Set the cap to at least 0.15 XLM to compare two fees in a dispute.');
  }
  const child = fork(worker, ['--exchange'], {
    env: workerEnv(), execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const close = () => { if (child.connected) child.disconnect(); };
  const failure = 'Local provider unavailable. The original remains unpaid. Start a new local check.';
  function send(value) {
    return new Promise((resolve, reject) => {
      if (!child.connected) return reject(new Error(failure));
      const timer = setTimeout(() => { fail(); child.kill(); }, 12000);
      function cleanup() {
        clearTimeout(timer);
        child.off('message', done);
        child.off('disconnect', fail);
        child.off('error', fail);
      }
      function fail() { cleanup(); reject(new Error(failure)); }
      function done(message) { cleanup(); resolve(message); }
      child.once('message', done).once('disconnect', fail).once('error', fail);
      child.send(value, err => { if (err) fail(); });
    });
  }
  try {
    const { id, csv, cap } = base.report;
    const bill = await send({ id, csv, cap, scenario: 'offset' });
    const analysis = attachMeter(base, bill);
    if (analysis.meter.statements.length !== 1) throw new Error('Expected just the original bill.');
    return { bundle: { schema: 'orbitpact-bundle/2', analysis }, revise: send, close };
  } catch (err) { close(); throw err; }
}
