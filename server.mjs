import http from 'node:http';
import { inspectLive } from './src/inspect.mjs';
import { replayMppProof } from './src/mpp-proof.mjs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { workspace, createBundle } from './src/workspace.mjs';
import { sample, validId } from './src/quotes.mjs';
import { NetworkError, readHistory } from './src/stellar.mjs';
import { verifyBundle } from './src/pair.mjs';

import { disputeNote } from './src/dispute.mjs';
import { correctedAnalysis, inspectAnalysis } from './src/meter.mjs';
import { demoReceipt, confirmReceipt } from './src/receipt.mjs';
import { traceOperations } from './src/operations.mjs';
import { compareRegister } from './src/register.mjs';
import { auditBatch, batchCsv } from './src/batch.mjs';
import { demoProof, demoInvoice, demoBatch } from './src/demo.mjs';
import { auditUsage } from './src/usage.mjs';
import { invoiceTemplate, reconcileInvoice } from './src/invoice.mjs';

const assets = new Map([
  ['/workspace', ['index.html', 'text/html']], ['/ui.css', ['ui.css', 'text/css']],
  ['/ui.js', ['ui.js', 'text/javascript']], ['/cargo.svg', ['cargo.svg', 'image/svg+xml']],
  ['/columns.js', ['columns.js', 'text/javascript']],
  ['/register.js', ['register.js', 'text/javascript']],
  ['/batch.js', ['batch.js', 'text/javascript']], ['/batch.css', ['batch.css', 'text/css']],
  ['/receipt.js', ['receipt.js', 'text/javascript']], ['/receipt.css', ['receipt.css', 'text/css']],
  ['/orbit.webp', ['desk/orbit.webp', 'image/webp']],
  ['/logo.svg', ['logo.svg', 'image/svg+xml']],
  ['/common.js', ['common.js', 'text/javascript']], ['/meter.js', ['meter.js', 'text/javascript']],
  ['/invoice.js', ['invoice.js', 'text/javascript']], ['/invoice.css', ['invoice.css', 'text/css']],
]);

async function body(req, limit = 600000) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Error('JSON required.');
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw new Error(limit === 600000 ? 'Use a file under 600 KB.' : 'Keep the encoded batch under 2 MB.');
    parts.push(part);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); }
  catch { throw new Error('Invalid JSON. Choose an OrbitPact bundle.'); }
}

// Derived presentation state is never taken from a stored or uploaded proof.
function present(bundle) {
  const { gate } = verifyBundle(bundle);
  if (bundle.purpose === 'local-dispute' && gate && !gate.matches) {
    const dispute = disputeNote(bundle.analysis);
    const proposal = gate.canCorrect ? inspectAnalysis(correctedAnalysis(bundle.analysis)).gate : undefined;
    return { ...bundle, gate, dispute, proposal };
  }
  return { ...bundle, gate };
}

export function createServer(store = workspace(), { allowTestnet = false } = {}) {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'");
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      const host = req.headers.host;
      const port = req.socket.localPort;
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) ||
          (req.headers.origin && req.headers.origin !== `http://${host}`) ||
          (req.method === 'POST' && req.headers['x-orbitpact'] !== '1')) {
        return send(403, { error: 'Use the local OrbitPact page.' });
      }
      const pathname = req.url.split('?')[0];
      if (req.method === 'GET') {
        if (assets.has(pathname)) {
          const [filename, type] = assets.get(pathname);
          return send(200, await readFile(new URL(`./public/${filename}`, import.meta.url)), type);
        }
        if (['/', '/index.html', '/review.html', '/split.html', '/split-compat.html', '/inspector', '/inspector.html', '/receipt-lab.html'].includes(pathname)) {
          const file = pathname === '/receipt-lab.html' ? 'receipt-lab.html'
            : pathname.startsWith('/inspector') ? 'inspector.html'
            : ['/split.html', '/split-compat.html'].includes(pathname) ? 'split.html'
            : pathname === '/index.html' ? 'index.html' : 'review.html';
          // The generated page pins its own inline script by digest. Restrict
          // network requests to the local read-only adapter on this route.
          const html = await readFile(new URL(`./${file}`, import.meta.url), 'utf8');
          // Don't guess from the hostname: static servers also run on localhost.
          const page = ['review.html','index.html','inspector.html'].includes(file)
            ? html.replace('<body>', '<body data-workspace>') : html;
          const pin=page.match(/script-src '(sha256-[A-Za-z0-9+/=]+)'/);
          if (!pin) throw new Error(`Missing script digest: ${file}`);
          res.setHeader('Content-Security-Policy',`default-src 'none'; frame-ancestors 'none'; script-src '${pin[1]}'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'`);
          return send(200,page,'text/html');
        }
        if (pathname === '/api/mode') return send(200, {settlement:allowTestnet === true});
        if (pathname === '/api/register') return send(200, await store.register.read());
        if (pathname === '/api/runs') return send(200, await store.list());
        if (pathname === '/api/sample') return send(200, createBundle(sample, '0.40'));
        if (pathname.startsWith('/api/demo-batch/')) return send(200, await demoBatch(pathname.slice('/api/demo-batch/'.length)));
        // Fixed offline case only. The browser cannot request a lookup or a charge.
        if (req.url === '/api/mpp-proof') return send(200, await replayMppProof());
        if (pathname === '/api/receipt') return send(200, await demoReceipt());
        if (pathname === '/api/receipt/live') return send(200, await confirmReceipt(await demoReceipt()));
        if (pathname === '/api/demo-proof') return send(200, await demoProof());
        if (pathname.startsWith('/api/demo-invoice/')) {
          return send(200, await demoInvoice(pathname.slice('/api/demo-invoice/'.length)));
        }
        const id = pathname.slice('/api/runs/'.length);
        if (pathname.startsWith('/api/runs/') && validId(id)) return send(200, present(await store.get(id)));
      }
      if (req.method === 'POST') {
        if (pathname === '/api/register') {
          const request = await body(req,2000000);
          const allowed = request.action === 'record'
            ? ['action','head','reviewId','proofs','invoices','excluded'] : ['action','head','target'];
          if (Object.keys(request).some(k => !allowed.includes(k))) throw new Error('Unexpected register input.');
          return send(200,await store.register.change(request));
        }
        if (pathname === '/api/batch') {
          const input = await body(req, 2000000);
          if (Object.keys(input).some(k => !['proofs','invoices','excluded','replay'].includes(k))) {
            throw new Error('Batch review only accepts proof and invoice inputs, exclusions or a replay.');
          }
          const report = auditBatch(input);
          // Keep the reproducible offline export separate from mutable local state.
          const register = compareRegister(await store.register.read(),report);
          return send(200, {report, csv:batchCsv(report), register});
        }
        const data = await body(req);
        if (pathname === '/api/inspect') {
          if (Object.keys(data).length!==1 || !Object.hasOwn(data,'hash')) throw new Error('Only a transaction hash is accepted.');
          return send(200, await inspectLive(data.hash));
        }
        if (pathname === '/api/trace') return send(200, await traceOperations(data.bundle));
        if (pathname === '/api/runs') return send(201, present(await store.create(data.csv, data.cap, data.sampleId, data.scenario)));
        if (pathname === '/api/disputes') return send(201, present(await store.startDispute(data)));
        if (pathname === '/api/request-correction') return send(200, present(await store.requestCorrection(data.id, data.fingerprint)));
        if (pathname === '/api/correct') return send(200, present(await store.correct(data.id, data.fingerprint, data.proposal)));
        if (pathname === '/api/settle') {
          if (allowTestnet !== true) return send(403, {error:'Settlement disabled. This workspace is in review mode.'});
          return send(200, present(await store.pay(data.id, data.fingerprint)));
        }
        if (pathname === '/api/usage') {
          return send(200, auditUsage(data.order, data.response, data.provider, data.correction === true, data.reply));
        }
        if (pathname === '/api/invoice-template') return send(200, { csv: invoiceTemplate(data.bundle) });
        if (pathname === '/api/invoice') {
          const audit = await reconcileInvoice(data.bundle, data.csv, { online: data.online === true, separateSnapshot:true });
          return send(200, audit);
        }
        if (pathname === '/api/verify') {
          const result = data.online === true ? await readHistory(data.bundle) : verifyBundle(data.bundle);
          return send(200, result);
        }
      }
      send(404, { error: 'Not found.' });
    } catch (e) {
      if (e.code === 'ENOENT') return send(404, { error: 'Review not found.' });
      if (e instanceof NetworkError) return send(502, { error: e.message });
      if (e.code || e instanceof TypeError) return send(400, { error: 'Unable to read this review. Check the file and try again.' });
      send(400, { error: e.message.slice(0, 250) });
    }
  });
  server.once('close', () => store.close?.());
  return server;
}

function listen(allowTestnet) {
  const port = Number(process.env.PORT ?? 4173);
  const server = createServer(workspace(), { allowTestnet });
  server.on('error', e => { console.error(`Cannot start on ${port}: ${e.code}`); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`OrbitPact • http://127.0.0.1:${server.address().port} • ${allowTestnet ? 'Testnet settlement enabled' : 'Review mode · settlement disabled'}`));
}

export function startReview() { listen(false); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const allowTestnet = args.length === 1 && args[0] === '--allow-testnet';
  if (args.length && !allowTestnet) throw new Error('Usage: node server.mjs [--allow-testnet]');
  listen(allowTestnet);
}
