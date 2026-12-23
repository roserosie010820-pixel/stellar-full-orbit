import {readFile,stat} from 'node:fs/promises';
import {exampleCases,inspectLive} from '../src/inspect.mjs';
import {checkHash,compareClaims,paymentTemplate,reviewCsv} from '../src/claims.mjs';

// Live lookup requires an explicit hash. A file never triggers a network request.
const args=process.argv.slice(2);
try {
  const complete=args.at(-1)==='--complete';
  if(complete)args.pop();
  let expectedRecipient='';
  if(args.at(-2)==='--recipient') expectedRecipient=args.splice(-2)[1];
  const example=args[0]==='--example';
  if(!['--online','--example'].includes(args[0]) || !args[1] || args.length>4 || (args[3] && args[3]!=='--csv')) {
    throw new Error('Usage: npm run inspect -- (--example repeat|separate | --online HASH) [invoice.csv [--csv]] [--recipient G_ADDRESS [--complete]]');
  }
  if(complete && !expectedRecipient) throw new Error('Full coverage requires --recipient G_ADDRESS.');
  if(!example && !args[2] && expectedRecipient) throw new Error('Include an invoice to compare the recipient.');
  let csv;
  if(args[2]) {
    const info=await stat(args[2]);
    if(!info.isFile() || info.size>131072) throw new Error('Use an invoice CSV under 128 KiB.');
    csv=new TextDecoder('utf-8',{fatal:true}).decode(await readFile(args[2]));
  }
  let refs;
  if(example) {
    if(!['repeat','separate'].includes(args[1])) throw new Error('Choose repeat or separate.');
    const sample=(await exampleCases())[args[1]];
    refs=sample.refs;
    csv??=sample.csv;
  } else refs=[await inspectLive(checkHash(args[1]))];
  if(csv===undefined) {
    console.error('Reference only, not an independent invoice. Includes all classic payments, possibly returns.');
    process.stdout.write(paymentTemplate(refs[0]));
  } else {
    const report=compareClaims(refs,csv,expectedRecipient,complete);
    const evidence=example?'archive':'horizon_xdr';
    process.stdout.write(args[3]?reviewCsv(report,evidence):JSON.stringify({evidence,...report},null,2)+'\n');
    if(report.needsReview) process.exitCode=2;
  }
} catch(e) {
  console.error(e.code?'Unable to read input or evidence.':e.message);
  process.exitCode=1;
}
