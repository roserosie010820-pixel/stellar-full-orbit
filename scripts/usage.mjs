// No construction or submission of Stellar transactions on this path.
import { auditUsage, readJson } from '../src/usage.mjs';

try {
  const [input, response, provider, flag, ...rest] = process.argv.slice(2);
  if (!provider || rest.length || (flag !== undefined && flag !== '--correction')) {
    throw new Error('Usage: node scripts/usage.mjs request.json response.json trusted-public-key [--correction]');
  }
  const outcome = auditUsage(await readJson(input, 220000), await readJson(response, 32768), provider, !!flag);
  console.log(JSON.stringify(outcome, null, 2));
  if (!outcome.matches) process.exitCode = 2;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
