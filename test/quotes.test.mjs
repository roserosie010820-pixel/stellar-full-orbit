import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, sample, replay } from '../src/quotes.mjs';

for (const [cap, due, refund, blocked] of [
  ['0.40', '0.3', '0.1', 'stress'], ['0.30', '0.3', '0', 'stress'],
  ['0.29', '0.15', '0.14', 'rank'], ['0.2999999', '0.15', '0.1499999', 'rank'],
  ['0.55', '0.55', '0', null], ['0.05', '0.05', '0', 'dedupe'],
]) test(`cap ${cap}: never execute or bill the first unaffordable tool`, () => {
  const { report } = analyze(sample, cap);
  assert.equal(report.due, due);
  assert.equal(report.refund, refund);
  assert.equal(report.calls.at(-1).cumulative, due);
  assert.equal(report.calls.find(c => c.status === 'blocked')?.tool ?? null, blocked);
  if (blocked) assert.equal(report.outputs[blocked], undefined);
  assert.deepEqual(Object.keys(report.outputs), report.calls.filter(c => c.status === 'done').map(c => c.tool));
});

test('quote IDs, duplicate origins, freight, price gap and stress are auditable', () => {
  const { outputs } = analyze(sample, '0.55').report;
  assert.deepEqual(outputs.dedupe.repeats, [{ line: 'Q-202', kept: 3, removed: 4 }]);
  assert.deepEqual(outputs.rank.costs.map(c => c.total), [103500,108000,108000]);
  assert.equal(outputs.rank.leader, 'Juniper');
  assert.equal(outputs.rank.gap, 4500);
  assert.equal(outputs.stress.costs[0].total, 104375);
});

test('UTF-8 BOM, quoted commas, CRLF, tied lowest and stress rounding', () => {
  const csv = '\uFEFF' + sample.split('\n')[0] + '\r\n"A, ""Co""",a,1,1.01,0.02\r\nB,b,1,1.03,0';
  const { outputs } = analyze(csv, '0.55').report;
  assert.equal(outputs.rank.leader, null);
  assert.equal(outputs.rank.costs[0].vendor, 'A, "Co"');
  assert.equal(outputs.stress.leader,'B');
  assert.equal(outputs.stress.costs[1].total, 104);
});

test('invalid formats, conflicting IDs, unequal quantities and duplicate suppliers stop the order', () => {
  for (const csv of [sample.replace('100','11'), sample.replace('10.00','10.01'), sample.replace('60','6.123'),
    sample.replace('Aster','Marlin'), sample.replace('Aster','"Aster'), sample.replace('Q-101,','Q-101,,'),
    sample.replace('9.75','1e6'), sample.repeat(1000)]) assert.throws(() => analyze(csv, '0.4'));
  for (const cap of ['10.1', '0.01', 1, '', '7e-8']) assert.throws(() => analyze(sample, cap));
});

test('replay fails for changes to raw input, total, price, skipped result, and tool hash', () => {
  const original = analyze(sample, '0.4');
  assert.deepEqual(replay(original), original);
  for (const edit of [r => r.csv += '\n', r => r.due = '1', r => r.outputs.rank.gap++,
    r => r.calls[0].price = '1', r => r.outputs.stress = {}, r => r.calls[0].outputHash = 'fake']) {
    const changed = structuredClone(original);
    edit(changed.report);
    assert.throws(() => replay(changed), /mismatch/);
  }
});
