// No construction or submission of Stellar transactions on this path.
import { auditUsage, readJson } from '../src/usage.mjs';

try {
  const [input, response, provider, flag, file, ...rest] = process.argv.slice(2);
  const flags = [undefined, '--correction', '--dispute', '--reply'];
  if (!provider || rest.length || !flags.includes(flag) || (flag === '--reply') !== (file !== undefined)) {
    throw new Error('Usage: node scripts/usage.mjs request.json response.json trusted-public-key [--dispute | --correction | --reply reply.json]');
  }
  const reply = file === undefined ? undefined : await readJson(file, 32768);
  const outcome = auditUsage(await readJson(input, 220000), await readJson(response, 32768), provider, flag === '--correction', reply);
  if (flag === '--dispute' && !outcome.dispute) throw new Error('No disputed lines.');
  console.log(JSON.stringify(flag === '--dispute' ? outcome.dispute : outcome, null, 2));
  if (!outcome.matches) process.exitCode = 2;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
