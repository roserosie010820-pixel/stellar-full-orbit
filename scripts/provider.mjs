// Reference tool service. One ephemeral identity per job. Optional two-turn local IPC.
// No buyer transaction, private key, filesystem input or network connection required.
import { Keypair } from '@stellar/stellar-sdk/base';
import { analyze, validId } from '../src/quotes.mjs';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { matchLines } from '../src/match.mjs';
import { formatDispute } from '../src/dispute.mjs';
import { eventId, statementId, statementText } from '../src/meter.mjs';
import { parseXlm, formatXlm } from '../src/accounting.mjs';

function prepare({ csv, cap, id, scenario = 'clean' }) {
  if (!validId(id) || !['clean', 'retry', 'offset'].includes(scenario)) throw new Error('Bad tool request.');
  const key = Keypair.random();
  const provider = key.publicKey();
  const events = [], usage = [];
  // Meter only after successful execution, not from a buyer's payment plan.
  const base = analyze(csv, cap, id, (tool, amount, outputHash) => {
    const ref = eventId(id, tool);
    events.push({ id: ref, outputHash });
    usage.push({ eventId: ref, amount });
  });
  let previous = null;
  function sign(charges) {
    const text = statementText(base.fingerprint, provider, events, previous, charges);
    const signature = Buffer.from(key.signMessage(text)).toString('base64');
    previous = statementId(text, signature);
    return { charges, signature };
  }
  // Deliberate billing faults never alter the recorded usage.
  const statements = [];
  if (scenario === 'retry') statements.push(sign([...usage, usage[0]]));
  if (scenario === 'offset') {
    const erroneous = structuredClone(usage);
    const last = erroneous.at(-1);
    const duplicate = usage.length > 1 ? usage[0] : { ...usage[0], amount: '0.01' };
    last.amount = formatXlm(parseXlm(last.amount) - parseXlm(duplicate.amount));
    statements.push(sign([...erroneous, duplicate]));
  }
  if (scenario === 'clean') statements.push(sign(usage));
  const bill = { provider, events, statements };
  function revise(note) {
    // Reconcile against the provider's original execution log, not buyer
    // prices, and do not execute the tool again to issue a replacement.
    const item = charge => ({ tool: charge.eventId.slice(id.length + 1), amount: parseXlm(charge.amount) });
    const rows = statements[0].charges.map((charge, i) => ({ ...item(charge), row: i + 1 }));
    const { matches, lines } = matchLines(usage.map(item), rows, base.report.calls);
    if (matches) throw new Error('No disputed bill.');
    const expected = formatDispute(id, provider, previous, lines.map(({ operation, ...line }) => line));
    if (!isDeepStrictEqual(note, expected)) throw new Error('This dispute does not describe our original.');
    // Never sign caller-supplied prices. Use the fees from this execution only.
    return sign(usage);
  }
  return { bill, revise, includeCorrection: () => statements.push(sign(usage)) };
}

// The interactive worker accepts exactly two messages. Only the first bill
// leaves the worker before a dispute arrives. No key material goes over IPC.
async function exchange() {
  const [request] = await once(process, 'message');
  const { bill, revise } = prepare(request);
  const reply = once(process, 'message');
  process.send(bill);
  const [note] = await reply;
  process.send(revise(note));
  process.disconnect();
}

async function singleReply() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 220000) throw new Error('Oversized request.');
    chunks.push(chunk);
  }
  const request = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
  const { bill, includeCorrection } = prepare(request);
  // Backwards-compatible one-shot fixtures include both signatures at once.
  if (request.scenario === 'offset' || request.scenario === 'retry') includeCorrection();
  process.stdout.write(JSON.stringify(bill) + '\n');
}

try {
  if (process.argv[2] === '--exchange' && process.send) await exchange();
  else await singleReply();
} catch {
  console.error('Cannot execute this order. Check the input CSV, cap, ID and demonstration mode.');
  if (process.connected) process.disconnect();
  process.exitCode = 1;
}
