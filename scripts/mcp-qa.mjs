import { client } from './stdio-client.mjs';
import assert from 'node:assert/strict';

const args = process.argv.slice(2);
const online = args[0] === '--online';
const paymentReview = args[0] === '--payment-review';
if (args.length !== Number(online || paymentReview)) {
  throw new Error('Usage: node scripts/mcp-qa.mjs [--online | --payment-review]');
}
const paymentHash = '4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6';
const paymentRecipient = 'GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325';
const host = client(
  paymentReview
    ? ['--payment-review', paymentHash, 'examples/inspect-repeat.csv', `--recipient=${paymentRecipient}`, '--complete']
    : [],
  online || paymentReview ? 85000 : 15000,
);

async function tool(name, options) {
  const { result, error } = await host.call(name, options);
  if (error || result.isError) throw new Error(error?.message ?? result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
}

function containsKey(value, key) {
  if (Array.isArray(value)) return value.some(item => containsKey(item, key));
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([name, child]) => name === key || containsKey(child, key));
}

try {
  const { protocolVersion } = await host.init();
  const { tools } = (await host.request('tools/list')).result;
  assert.equal(tools.length, paymentReview ? 5 : 4);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.destructiveHint));

  if (paymentReview) {
    const spec = tools.find(t => t.name === 'review_pinned_payment');
    assert.ok(spec?.annotations.openWorldHint);
    assert.deepEqual(spec.inputSchema, { type: 'object', properties: {}, required: [], additionalProperties: false });
    const report = await tool('review_pinned_payment');
    assert.deepEqual(
      [report.online, report.envelopeVerified, report.authorization, report.serviceVerified, report.redacted, report.hostMayForward],
      [true, true, false, false, true, true],
    );
    assert.deepEqual(
      [report.summary.exceptions, report.summary.matched, report.summary.reused, report.coverage.uncovered.length],
      [6, 0, 3, 0],
    );
    assert.deepEqual(report.coverage.totals, [{ asset: 'XLM', claimed: '0.6', paid: '0.3' }]);
    assert.equal(report.findings.length, 6);
    assert.ok(report.findings.every(f => f.row && f.invoice && Array.isArray(f.issues)));
    for (const key of ['payments', 'rows', 'from', 'to', 'envelope', 'csv', 'expectedRecipient']) {
      assert.equal(containsKey(report, key), false, `redacted MCP result contains ${key}`);
    }
    console.log(JSON.stringify({
      protocolVersion,
      tool: spec.name,
      readOnly: true,
      redacted: report.redacted,
      hostMayForward: report.hostMayForward,
      online: report.online,
      envelopeVerified: report.envelopeVerified,
      authorization: report.authorization,
      serviceVerified: report.serviceVerified,
      hash: report.hash,
      ledger: report.ledger,
      summary: report.summary,
      findings: report.findings,
      coverage: report.coverage,
    }, null, 2));
  } else {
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
    assert.deepEqual([proof.online, proof.signed, proof.due, proof.refund], [online, true, '0.3', '0.1']);
    console.log(JSON.stringify({
      protocolVersion,
      tools: tools.map(t => t.name),
      readOnly: true,
      columns: ['case', 'match', 'billed', 'signed', 'excess', 'shortfall', 'online'],
      cases,
      receipt: {
        id: proof.id,
        online,
        due: proof.due,
        refund: proof.refund,
        ledgers: online ? [proof.receipts.open.ledger, proof.receipts.close.ledger] : null,
      },
    }, null, 2));
  }
} finally {
  await host.finish();
}
