import { Networks, Keypair } from '@stellar/stellar-sdk';
import { setTimeout as pause } from 'node:timers/promises';
import { parseXlm } from './accounting.mjs';
import { signPair, receipt, verifyBundle, matchReceipts } from './pair.mjs';
import { assertPayable, inspectAnalysis } from './meter.mjs';

const horizon = 'https://horizon-testnet.stellar.org';
const faucet = 'https://friendbot.stellar.org';

export class NetworkError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

async function request(url, body) {
  let response, data;
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET', body, redirect: 'error', signal: AbortSignal.timeout(body ? 35000 : 25000),
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    data = await response.json().catch(() => null);
  } catch (e) {
    throw new NetworkError(`${new URL(url).hostname} unavailable (${e.cause?.code || e.name}). Check connectivity. No replacement payment was constructed.`);
  }
  if (!response.ok || !data) {
    const codes = data?.extras?.result_codes;
    const operations = Array.isArray(codes?.operations) ? codes.operations : [];
    const reason = codes ? [codes.transaction, ...operations].filter(Boolean).join(', ') : '';
    throw new NetworkError(`${new URL(url).hostname}: HTTP ${response.status} ${reason}`.trim(), response.status);
  }
  return data;
}

export async function checkNetwork() {
  const root = await request(`${horizon}/`);
  if (root.network_passphrase !== Networks.TESTNET) throw new NetworkError('Unexpected Stellar network. Stopped before creating test accounts.');
  return root.history_latest_ledger;
}

async function lookup(hash) {
  try { return await request(`${horizon}/transactions/${hash}`); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

async function account(publicKey) {
  const record = await request(`${horizon}/accounts/${publicKey}`);
  if (record.id !== publicKey) throw new NetworkError('Unexpected test account.');
  const balances = record.balances.filter(b => b.asset_type === 'native');
  if (balances.length !== 1) throw new NetworkError('Missing native XLM balance.');
  if (!Number.isSafeInteger(record.num_sponsoring) || record.num_sponsoring < 0) throw new NetworkError('Missing sponsored-reserve state.');
  return { sequence: record.sequence, balance: balances[0].balance, sponsoring: record.num_sponsoring };
}

async function prepare(analysis) {
  // New orders pay only the disposable address already signed by the tool.
  // A previous attempt may have funded this provider before plan preparation failed.
  const { gate } = inspectAnalysis(analysis);
  if (!gate) throw new Error('A signed provider bill is required.');
  assertPayable(gate, analysis.meter.provider);
  const buyer = Keypair.random(), provider = gate.provider;
  try { await account(provider); }
  catch (e) {
    if (e.status !== 404) throw e;
    await request(`${faucet}/?addr=${provider}`);
  }
  await request(`${faucet}/?addr=${buyer.publicKey()}`);
  for (let i = 0; i < 7; i++) {
    try {
      const [buyerState, providerState] = await Promise.all([account(buyer.publicKey()), account(provider)]);
      const plan = signPair(analysis, buyer, buyerState.sequence, provider);
      plan.baseline = { buyer: buyerState.balance, provider: providerState.balance, buyerSponsoring: buyerState.sponsoring };
      return plan;
    } catch (e) { if (e.status !== 404) throw e; }
    await pause(1500);
  }
  throw new NetworkError('Friendbot accounts are not visible in Horizon yet. No task was funded.');
}

export const testnet = {
  checkNetwork,
  prepare,
  lookup,
  // A close has at most four steps, a refund and a merge. Never accept
  // pagination or arbitrary URLs from an uploaded proof.
  async operations(hash, limit=10) {
    const page = await request(`${horizon}/transactions/${hash}/operations?order=asc&limit=${limit===100?100:10}`);
    return page._embedded?.records;
  },
  getAccount: account,
  submit: tx => request(`${horizon}/transactions`, new URLSearchParams({ tx: tx.envelope })),
};

async function ensure(tx, net) {
  const previous = await net.lookup(tx.hash);
  if (previous) return previous;
  try {
    await net.submit(tx);
  } catch (e) {
    if (e.status === 400 || e.status === 409) {
      const record = await net.lookup(tx.hash);
      if (record) return record;
    }
    throw e;
  }
  for (let i = 0; i < 7; i++) {
    const record = await net.lookup(tx.hash);
    if (record) return record;
    await pause(1200);
  }
  throw new NetworkError('Not indexed yet. Resume this order to inspect and retry the same signed transaction hashes.');
}

class SnapshotDrift extends NetworkError {}

export function balanceReceipt(plan, analysis, open, close, [buyer, provider]) {
  if (!plan.baseline || !buyer || !provider) throw new NetworkError('Missing independent Testnet balance checks.');
  const due = parseXlm(analysis.report.due);
  const actualFees = parseXlm(open.fee) + parseXlm(close.fee);
  const expectedProvider = parseXlm(plan.baseline.provider) + due;
  const expectedBuyer = parseXlm(plan.baseline.buyer) - due - actualFees;
  if (expectedProvider !== parseXlm(provider.balance) || expectedBuyer !== parseXlm(buyer.balance)
      || plan.baseline.buyerSponsoring !== buyer.sponsoring) {
    throw new SnapshotDrift(`Balance mismatch; buyer expected ${expectedBuyer} got ${parseXlm(buyer.balance)}, provider expected ${expectedProvider} got ${parseXlm(provider.balance)}, sponsored reserves ${plan.baseline.buyerSponsoring} → ${buyer.sponsoring}. NOT VERIFIED.`);
  }
  return { buyerStart: plan.baseline.buyer, buyerEnd: buyer.balance,
    providerStart: plan.baseline.provider, providerEnd: provider.balance,
    buyerSponsoringStart: plan.baseline.buyerSponsoring, buyerSponsoringEnd: buyer.sponsoring };
}

export async function settle(bundle, save, net = testnet) {
  const { gate } = verifyBundle(bundle);
  if (!gate && !bundle.plan) throw new Error('Legacy reviews are read-only. Run a new metered review.');
  assertPayable(gate, bundle.analysis.meter?.provider);
  await net.checkNetwork();
  const plan = bundle.plan ?? await net.prepare(bundle.analysis);
  const prepared = { ...bundle, plan };
  verifyBundle(prepared);
  // Save the exact signed envelopes before submission. A restart can retry only these hashes.
  if (!bundle.plan) await save(prepared);
  const open = receipt(plan, 'open', await ensure(plan.open, net));
  const close = receipt(plan, 'close', await ensure(plan.close, net));
  const balances = balanceReceipt(plan, bundle.analysis, open, close,
    await Promise.all([net.getAccount(plan.parties.buyer), net.getAccount(plan.parties.provider)]));
  const receipts = { open, close, balances };
  matchReceipts(bundle.receipts, receipts);
  const complete = { ...prepared, receipts };
  await save(complete);
  return complete;
}

// History and a present account snapshot answer different questions. Never
// turn a missing/changed snapshot into a full confirmation. In particular,
// validate any *saved* evidence before attributing drift to current accounts.
export async function readHistory(bundle, net = testnet) {
  const check = verifyBundle(bundle);
  if (!check.signed) throw new Error('No signed Testnet transactions in this bundle.');
  await net.checkNetwork();
  const [open, close] = await Promise.all(['open', 'close'].map(async phase =>
    receipt(bundle.plan, phase, await net.lookup(bundle.plan[phase].hash))));
  const {plan,analysis,receipts:saved} = bundle;
  if (close.ledger < open.ledger) throw new Error('Invalid ledger order.');
  if (saved) {
    const b = saved.balances;
    if (!b) throw new Error('Missing saved balance evidence.');
    const balances = balanceReceipt(plan,analysis,open,close,[
      {balance:b.buyerEnd,sponsoring:b.buyerSponsoringEnd}, {balance:b.providerEnd},
    ]);
    matchReceipts(saved,{open,close,balances});
  }
  const partial = { ...check, history:true, receipts:{open,close} };
  if (!plan.baseline) return {...partial,balanceStatus:'unavailable'};
  let accounts;
  try {
    accounts = await Promise.all([net.getAccount(plan.parties.buyer),net.getAccount(plan.parties.provider)]);
  } catch (e) {
    if (!(e instanceof NetworkError)) throw e;
    return {...partial,balanceStatus:'unavailable'};
  }
  let balances;
  try { balances = balanceReceipt(plan,analysis,open,close,accounts); }
  catch (e) {
    if (!(e instanceof NetworkError)) throw e;
    return {...partial,balanceStatus:e instanceof SnapshotDrift ? 'different' : 'unavailable'};
  }
  const receipts = {open,close,balances};
  matchReceipts(saved,receipts);
  return {...partial,online:true,balanceStatus:'matched',receipts};
}

// Strict consumers (including payment recovery, CLI and MCP) must never
// accept partial verification as success.
export async function verifyOnline(bundle, net = testnet) {
  const read = await readHistory(bundle,net);
  if (!read.online) throw new NetworkError(`Transactions confirmed; current balance check ${read.balanceStatus}. NOT FULLY VERIFIED.`);
  return read;
}




