import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { inspectSignedBill } from '../src/plan-review.mjs';

const bundle = 'evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json';
const buyer = 'GB5MMKHGYAXXAUWERJHCPNDOU3MVXAQR3F4YJRFXTAH26CRK3NXIPB4E';
const provider = 'GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325';
const cli = (...args) => spawnSync(process.execPath, ['scripts/compare-plan.mjs', ...args], {encoding:'utf8'});
for (const [name,code] of [['before',2],['after',0]]) {
  test('Independent CLI and portable plan agree: ' + name, async () => {
    const file = `examples/equal-${name}.csv`;
    const result = cli(bundle,buyer,provider,file);
    assert.equal(result.status,code,result.stderr);
    const actual = JSON.parse(result.stdout);
    const expected = await inspectSignedBill(JSON.parse(await readFile(bundle)), buyer, provider, await readFile(file,'utf8'));
    assert.deepEqual(actual,JSON.parse(JSON.stringify(expected)));
    assert.equal(actual.ledger,null);
    assert.equal(actual.online,false);
    assert.equal(actual.invoice.summary.reused,code);
    assert.equal(actual.invoice.coverage.uncovered.length,code ? 1 : 0);
    assert.equal(actual.invoice.coverage.totals[0].claimed,'0.3');
  });
}
test('Invalid proof or invoice fails without emitting a partial verdict', () => {
  for (const args of [[bundle,provider,provider,'examples/equal-after.csv'],[bundle,buyer,provider,'README.md'],[]]) {
    const failure = cli(...args);
    assert.equal(failure.status,1);
    assert.equal(failure.stdout,'');
  }
});
