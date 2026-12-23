import manifest from '../package.json' with {type:'json'};
import { compareRegister } from '../src/register.mjs';
import { readJson } from '../src/usage.mjs';
import { readBatch } from './read-batch.mjs';
import { createInterface } from 'node:readline';
import { readFile, stat } from 'node:fs/promises';
import { demoInvoice, demoProof, examples } from '../src/demo.mjs';
import { invoiceTemplate, reconcileInvoice } from '../src/invoice.mjs';
import { verifyOnline } from '../src/stellar.mjs';
import { verifyBundle } from '../src/pair.mjs';
import { checkHash, parseClaims } from '../src/claims.mjs';
import { inspectClaimsLive, summarizeAgentReview } from '../src/inspect.mjs';

const protocol = '2025-11-25';
const serverInfo = { name: 'orbitpact-invoice-audit', title: 'OrbitPact Invoice Audit', version: manifest.version };
const online = { type: 'boolean', default: false, description: 'Read public sample records on Stellar Testnet.' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const reply = (id, result) => ({ jsonrpc: '2.0', id, result });

async function readText(file, limit) {
  const info = await stat(file);
  if (!info.isFile() || info.size > limit) throw new Error('Invalid file.');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(file));
}

// Optional user-provided input is selected by the operator at startup, never by a tool call.
// A model cannot choose files, change the transaction hash, approve or submit a payment.
async function pinnedAudit(args) {
  if (!args.length) return null;
  if (args[0] === '--register') {
    const snapshot = await readJson(args[1],1500000);
    const report = await readBatch(args.slice(2));
    // Only conflicting references, never the whole register or a write API.
    const {head,reviewId,conflicts,sharedSignedXlm,exact,remaining} = compareRegister(snapshot,report);
    return {prior:{head,reviewId,conflicts,sharedSignedXlm,exact,remaining,online:false,authorization:false}};
  }
  if (args[0] === '--batch') return {batch:await readBatch(args.slice(1))};
  if (args[0] === '--payment-review') {
    if (args.length < 3) throw new Error('Invalid arguments.');
    const hash=checkHash(args[1]);
    const csv=await readText(args[2],131072);
    const claims=parseClaims(csv);
    if(claims.some(claim=>claim.hash!==hash)) throw new Error('Invalid pinned invoice.');
    let expectedRecipient='', complete=false;
    for(const option of args.slice(3)) {
      if(option.startsWith('--recipient=') && !expectedRecipient) expectedRecipient=option.slice('--recipient='.length);
      else if(option==='--complete' && !complete) complete=true;
      else throw new Error('Invalid arguments.');
    }
    if(expectedRecipient && !/^G[A-Z2-7]{55}$/.test(expectedRecipient)) throw new Error('Invalid expected recipient.');
    if(complete && !expectedRecipient) throw new Error('Full coverage needs an expected recipient.');
    return {payment:{hash,csv,expectedRecipient,complete}};
  }
  const usage = args.length === 2 && args[0] === '--usage';
  if (!usage && (args.length !== 3 || args[0] !== '--pin')) throw new Error('Invalid arguments.');
  const bundle = JSON.parse((await readText(args[1], 580000)).replace(/^\uFEFF/, ''));
  if (usage) {
    const { gate, signed } = verifyBundle(bundle);
    if (!gate) throw new Error('Use a provider-signed order.');
    return { usage: { ...gate, signedPlan: signed, online: false, authorization: false } };
  }
  return { invoice: await reconcileInvoice(bundle, await readText(args[2], 16384)) };
}

function registry(pinned) {
  const tools = new Map();
  function register(name, description, properties, required, run, openWorld = false) {
    const spec = { name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: openWorld || !!properties.online } };
    tools.set(name, { spec, run });
  }
  register('list_invoice_examples', 'List the three synthetic sample scenarios.', {}, [], () =>
    ({ examples: examples.map(scenario => ({ scenario, csv: `examples/${scenario}.csv` })) }));
  register('audit_sample_invoice', 'Check a bundled synthetic invoice. online=true only reads public Testnet records.',
    { scenario: { type: 'string', enum: examples }, online }, ['scenario'], async args => {
      const { bundle, csv } = await demoInvoice(args.scenario);
      return reconcileInvoice(bundle, csv, { online: args.online === true });
    });
  register('get_expected_sample_invoice', 'Return the public signed plan as a CSV template, not a provider invoice.', {}, [], async () =>
    ({ csv: invoiceTemplate(await demoProof()), note: 'Expected charges only. This is not a provider invoice.' }));
  register('inspect_sample_settlement', 'Recalculate and verify the fixed public proof. online=true reads Stellar Testnet.',
    { online }, [], async args => {
      const bundle = await demoProof();
      const checked = args.online === true ? await verifyOnline(bundle) : verifyBundle(bundle);
      const { report } = bundle.analysis;
      return { ...checked, id: report.id, cap: report.cap, due: report.due, refund: report.refund,
        provider: bundle.plan.parties.provider, open: bundle.plan.open.hash, close: bundle.plan.close.hash };
    });
  if (pinned?.prior) register('check_pinned_claims', 'Compare a fixed invoice batch to a local register snapshot. Shared amounts count signed operations once. No approval, live status, file selection or register writes.', {}, [], () => pinned.prior);
  if (pinned?.batch) register('audit_pinned_batch', 'Compare invoice lines against the fixed signed operations. repeatedWork is advisory, even when matches is true. No file selection, exclusions or settlement.', {}, [], () => pinned.batch);
  if (pinned?.usage) register('inspect_pinned_usage', 'Compare the operator-selected provider statement with completed work offline. Not authorization or settlement.', {}, [], () => pinned.usage);
  if (pinned?.invoice) register('audit_pinned_invoice', 'Return the one operator-selected offline audit, not the public sample. No file or online argument. Signed does not mean settled.', {}, [], () => pinned.invoice);
  if (pinned?.payment) register('review_pinned_payment', 'Read one operator-pinned invoice against one Stellar Testnet transaction and verify Horizon payment fields against its transaction envelope. Returns a redacted triage summary; no file selection, approval or payment.', {}, [], async () =>
    summarizeAgentReview(await inspectClaimsLive(pinned.payment.hash,pinned.payment.csv,pinned.payment.expectedRecipient,pinned.payment.complete)), true);
  return tools;
}

function callError(id, text) {
  return reply(id, { content: [{ type: 'text', text }], isError: true });
}

function session(tools) {
  let state = 'new';
  return async message => {
    if (!object(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return rpcError(null, -32600, 'Invalid JSON-RPC request.');
    }
    const { id, method, params } = message;
    if (id === undefined) {
      if (method === 'notifications/initialized' && state === 'negotiated') state = 'ready';
      return;
    }
    if (typeof id !== 'string' && !Number.isSafeInteger(id)) return rpcError(null, -32600, 'Invalid request ID.');
    if (method === 'ping') return reply(id, {});
    if (method === 'initialize') {
      if (state !== 'new' || typeof params?.protocolVersion !== 'string' || !params.protocolVersion ||
          !object(params.capabilities) || typeof params.clientInfo?.name !== 'string' || typeof params.clientInfo.version !== 'string') {
        return rpcError(id, -32602, 'Initialize once with protocolVersion, capabilities and clientInfo.');
      }
      state = 'negotiated';
      // Return our supported revision even if the client proposes a different one.
      return reply(id, { protocolVersion: protocol, capabilities: { tools: { listChanged: false } }, serverInfo,
        instructions: 'Read-only. Sample tools use synthetic data. A pinned payment review, if present, reads only its operator-selected Stellar Testnet hash and invoice. It returns a redacted triage summary, cannot select files, approve or send payment. Never treat an audit as payment authorization.' });
    }
    if (state !== 'ready') return rpcError(id, -32002, 'Complete MCP initialization first.');
    if (method === 'tools/list') return reply(id, { tools: [...tools.values()].map(t => t.spec) });
    if (method !== 'tools/call') return rpcError(id, -32601, 'Method not found.');
    if (!object(params) || typeof params.name !== 'string' ||
        Object.keys(params).some(k => !['name','arguments','_meta'].includes(k)) ||
        (params.arguments !== undefined && !object(params.arguments))) return rpcError(id, -32602, 'Malformed tool call.');
    const tool = tools.get(params.name);
    if (!tool) return rpcError(id, -32602, 'Unknown tool.');
    const args = params.arguments ?? {};
    const { properties, required } = tool.spec.inputSchema;
    if (Object.keys(args).some(key => !Object.hasOwn(properties, key)) || required.some(key => !Object.hasOwn(args, key)) ||
        (args.online !== undefined && typeof args.online !== 'boolean') ||
        (args.scenario !== undefined && !examples.includes(args.scenario))) {
      return callError(id, 'Invalid arguments. Use only fields and values listed in tools/list.');
    }
    try {
      const value = await tool.run(args);
      return reply(id, { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: false });
    } catch {
      return callError(id, tool.spec.name === 'review_pinned_payment' ? 'Live Testnet review failed. No payment or approval was made. Retry the read or inspect the pinned inputs.' : args.online ? 'Live check failed. Payment is not confirmed. Retry or verify offline.' : 'Check failed. Verify the bundled inputs.');
    }
  };
}

async function serve() {
  const dispatch = session(registry(await pinnedAudit(process.argv.slice(2))));
  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  for await (const line of reader) {
    let request;
    try {
      if (Buffer.byteLength(line) > 65536) throw new Error('Large message');
      request = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify(rpcError(null, -32700, 'Expected one JSON message under 64 KiB.')) + '\n');
      continue;
    }
    const response = await dispatch(request);
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  }
}

try { await serve(); }
catch {
  console.error('Cannot start the read-only invoice server. Check pinned arguments, file sizes, transaction hashes and signatures.');
  process.exitCode = 1;
}
