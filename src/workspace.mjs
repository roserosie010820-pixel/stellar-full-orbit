import { readFile, writeFile, rename, mkdir, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { analyze, sample, validId } from './quotes.mjs';
import { verifyBundle } from './pair.mjs';
import { meteredOrder } from './provider.mjs';
import { correctedAnalysis } from './meter.mjs';
import { settle, verifyOnline } from './stellar.mjs';

export function createBundle(csv, cap, id) {
  return { schema: 'orbitpact-bundle/1', analysis: analyze(csv, cap, id) };
}

export async function readBundle(path) {
  const bundle = JSON.parse(await readFile(path, 'utf8'));
  verifyBundle(bundle);
  return bundle;
}

export async function saveJson(path, object) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(object, null, 2)}\n`, { mode: 0o600, flag: 'wx', flush: true });
  await rename(tmp, path);
}

// One local process per workspace. Single-flight prevents repeated UI clicks creating new plans.
export function workspace(root = fileURLToPath(new URL('../.local/orders/', import.meta.url)), net) {
  const jobs = new Map();
  function path(id) {
    if (!validId(id)) throw new Error('Invalid order ID.');
    return join(root, `${id}.json`);
  }
  async function get(id) {
    const bundle = await readBundle(path(id));
    if (bundle.analysis.report.id !== id) throw new Error('Order ID mismatch.');
    return bundle;
  }
  async function create(csv, cap, sampleId, scenario = 'clean') {
    if (sampleId !== undefined && (csv !== sample || cap !== '0.4' || !validId(sampleId) || scenario !== 'clean')) {
      throw new Error('Invalid sample request.');
    }
    const reopen = async () => {
      const stored = await get(sampleId);
      const { analysis } = stored;
      if (analysis.report.csv !== sample || analysis.report.cap !== '0.4' || !analysis.meter ||
          analysis.meter.statements.length !== 1) throw new Error('Order already exists.');
      return stored;
    };
    if (sampleId) {
      try { return await reopen(); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    const bundle = await meteredOrder(csv, cap, sampleId, scenario);
    await mkdir(root, { recursive: true });
    // Only create a new order. Reopening the same sample must not overwrite a signed plan.
    try {
      await writeFile(path(bundle.analysis.report.id), JSON.stringify(bundle), { flag: 'wx', mode: 0o600, flush: true });
    } catch (e) {
      if (e.code !== 'EEXIST' || !sampleId) throw e;
      return reopen();
    }
    return bundle;
  }
  async function list() {
    await mkdir(root, { recursive: true });
    const entries = [];
    for (const file of await readdir(root, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith('.json') || !validId(file.name.slice(0, -5))) continue;
      const id = file.name.slice(0, -5);
      const { mtimeMs } = await stat(path(id));
      entries.push({ id, mtimeMs });
    }
    return Promise.all(entries.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 30).map(async ({ id, mtimeMs }) => {
      try {
        const stored = await get(id);
        const { analysis, plan, receipts } = stored;
        return { id, mtimeMs, due: analysis.report.due, leader: analysis.report.outputs.rank?.leader,
          status: receipts ? 'Recheck receipts' : plan ? 'Pending' :
            verifyBundle(stored).gate?.matches === false ? 'On hold' : 'Reviewed' };
      } catch { return { id, mtimeMs, status: 'Unreadable' }; }
    }));
  }
  // Serialize changes per order. Duplicate clicks share one in-flight result;
  // a competing revision cannot overwrite a saved plan on a slow filesystem.
  function change(kind, id, fingerprint, action) {
    if (!validId(id) || typeof fingerprint !== 'string') return Promise.reject(new Error('Invalid order.'));
    const previous = jobs.get(id);
    if (previous) {
      if (previous.kind === kind && previous.fingerprint === fingerprint) return previous.job;
      return Promise.reject(new Error('Order busy. Review it again.'));
    }
    const job = get(id).then(bundle => {
      if (fingerprint !== bundle.analysis.fingerprint) throw new Error('Order changed. Review it again.');
      return action(bundle);
    }).finally(() => jobs.delete(id));
    jobs.set(id, { kind, fingerprint, job });
    return job;
  }
  function correct(id, fingerprint) {
    return change('correct', id, fingerprint, async bundle => {
      if (bundle.plan) throw new Error('Already signed.');
      const updated = { ...bundle, analysis: correctedAnalysis(bundle.analysis) };
      await saveJson(path(id), updated);
      return updated;
    });
  }
  function pay(id, fingerprint) {
    return change('pay', id, fingerprint, async bundle => {
      if (bundle.receipts) {
        // A cache hit is not verification.
        await verifyOnline(bundle, net);
        return bundle;
      }
      return settle(bundle, data => saveJson(path(id), data), net);
    });
  }
  return { create, get, list, pay, correct };
}
