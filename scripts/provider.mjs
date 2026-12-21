// Reference tool service. One request, one ephemeral identity, one response.
// No buyer transaction, private key, filesystem input or network connection required.
import { Keypair } from '@stellar/stellar-sdk/base';
import { analyze, validId } from '../src/quotes.mjs';
import { eventId, statementId, statementText } from '../src/meter.mjs';
import { parseXlm, formatXlm } from '../src/accounting.mjs';

function execute({ csv, cap, id, scenario = 'clean' }) {
  if (!validId(id) || !['clean', 'retry', 'offset'].includes(scenario)) throw new Error('Bad tool request.');
  const key = Keypair.random();
  const provider = key.publicKey();
  const events = [], usage = [];
  // Meter only after successful execution, not from a buyer's payment plan.
  const { fingerprint } = analyze(csv, cap, id, (tool, amount, outputHash) => {
    const ref = eventId(id, tool);
    events.push({ id: ref, outputHash });
    usage.push({ eventId: ref, amount });
  });
  let previous = null;
  function sign(charges) {
    const text = statementText(fingerprint, provider, events, previous, charges);
    const signature = Buffer.from(key.signMessage(text)).toString('base64');
    previous = statementId(text, signature);
    return { charges, signature };
  }
  // Fault injection is explicit. Supply a signed replacement for the exact same
  // events while the ephemeral identity is still available, never auto-accept it.
  const statements = [];
  if (scenario === 'retry') statements.push(sign([...usage, usage[0]]));
  if (scenario === 'offset') {
    const erroneous = structuredClone(usage);
    const last = erroneous.at(-1);
    const duplicate = usage.length > 1 ? usage[0] : { ...usage[0], amount: '0.01' };
    last.amount = formatXlm(parseXlm(last.amount) - parseXlm(duplicate.amount));
    statements.push(sign([...erroneous, duplicate]));
  }
  statements.push(sign(usage));
  return { provider, events, statements };
}

try {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 220000) throw new Error('Oversized request.');
    chunks.push(chunk);
  }
  const request = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
  process.stdout.write(JSON.stringify(execute(request)) + '\n');
} catch {
  console.error('Cannot execute this order. Check the input CSV, cap, ID and demonstration mode.');
  process.exitCode = 1;
}
