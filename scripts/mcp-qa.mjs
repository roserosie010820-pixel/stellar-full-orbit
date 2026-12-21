import { client } from './stdio-client.mjs';
import assert from 'node:assert/strict';

const args = process.argv.slice(2);
const online = args[0] === '--online';
if (args.length !== Number(online)) throw new Error('Usage: node scripts/mcp-qa.mjs [--online]');
const host = client([], online ? 85000 : 15000);
async function tool(name, options) {
  const { result, error } = await host.call(name, options);
  if (error || result.isError) throw new Error(error?.message ?? result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}
try {
  const { protocolVersion } = await host.init();
  const { tools } = (await host.request('tools/list')).result;
  assert.equal(tools.length, 4);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  const { examples } = await tool('list_invoice_examples');
  const { csv } = await tool('get_expected_sample_invoice');
  assert.equal(csv.trim().split('\n').length, 4);
  const cases = [];
  for (const { scenario } of examples) {
    const r = await tool('audit_sample_invoice', { scenario, online: online && scenario === 'overbill' });
    cases.push([scenario, r.matches, r.billed, r.signed, r.excess, r.shortfall, r.online]);
  }
  assert.deepEqual(cases, [
    ['overbill', false, '0.65', '0.3', '0.35', '0', online],
    ['equal-total', false, '0.3', '0.3', '0.05', '0.05', false],
    ['corrected', true, '0.3', '0.3', '0', '0', false],
  ]);
  const proof = await tool('inspect_sample_settlement', { online });
  assert.deepEqual([proof.online,proof.signed,proof.due,proof.refund], [online,true,'0.3','0.1']);
  console.log(JSON.stringify({ protocolVersion, tools: tools.map(t=>t.name), readOnly:true,
    columns:['case','match','billed','signed','excess','shortfall','online'], cases,
    receipt: { id:proof.id, online, due:proof.due, refund:proof.refund,
      ledgers: online ? [proof.receipts.open.ledger, proof.receipts.close.ledger] : null } }, null, 2));
} finally { await host.finish(); }
