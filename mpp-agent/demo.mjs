import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Keypair, Networks, rpc } from '@stellar/stellar-sdk';
import { Receipt } from 'mppx';
import { Mppx } from 'mppx/client';
import { stellar } from '@stellar/mpp/charge/client';
import { NETWORK_PASSPHRASE, SOROBAN_RPC_URLS, STELLAR_TESTNET, XLM_SAC_TESTNET } from '@stellar/mpp';
import { createMppAuditServer, TESTNET_CHARGE_XLM } from './server.mjs';
import { verifyMppReceipt, verifyStellarCharge } from './payment-proof.mjs';

if (NETWORK_PASSPHRASE[STELLAR_TESTNET] !== Networks.TESTNET || XLM_SAC_TESTNET[0] !== 'C') {
  throw new Error('The demo is not configured for Stellar Testnet XLM.');
}

async function fundWithFriendbot(keypair) {
  const url = new URL('https://friendbot.stellar.org/');
  url.searchParams.set('addr', keypair.publicKey());
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Friendbot funding failed (HTTP ${response.status}).`);
  await response.arrayBuffer();
}

const payer = Keypair.random();
const recipient = Keypair.random();
const externalId = randomUUID();
const events = [];
let transactionHash;
let server;

try {
  await fundWithFriendbot(payer);
  await fundWithFriendbot(recipient);
  server = createMppAuditServer({
    recipient: recipient.publicKey(),
    secretKey: randomBytes(32).toString('base64url'),
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local Testnet service did not start.');

  Mppx.create({
    methods: [stellar.charge({
      keypair: payer,
      mode: 'push',
      onProgress(event) {
        events.push(event.type);
        if (event.type === 'confirming' || event.type === 'paid') transactionHash = event.hash;
      },
    })],
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/audit/${externalId}`);
  if (!response.ok) throw new Error(`MPP audit request failed (HTTP ${response.status}).`);
  const result = await response.json();
  if (!transactionHash) throw new Error('MPP completed without a transaction hash.');
  if (result?.schema !== 'orbitpact-mpp-audit/1' || result.synthetic !== true) {
    throw new Error('The paid response did not contain the expected synthetic audit.');
  }

  const receipt = verifyMppReceipt(Receipt.fromResponse(response), { transactionHash, externalId });
  const rpcServer = new rpc.Server(SOROBAN_RPC_URLS[STELLAR_TESTNET]);
  const payment = verifyStellarCharge(await rpcServer.getTransaction(transactionHash), {
    transactionHash,
    payer: payer.publicKey(),
    recipient: recipient.publicKey(),
    amountXlm: TESTNET_CHARGE_XLM,
  });
  const auditSha256 = createHash('sha256').update(JSON.stringify(result)).digest('hex');

  console.log(JSON.stringify({
    schema: 'orbitpact-mpp-paid-audit/1',
    protocol: 'MPP Stellar charge',
    network: 'Stellar Testnet',
    asset: 'Test XLM',
    amountXlm: TESTNET_CHARGE_XLM,
    payer: payer.publicKey(),
    recipient: recipient.publicKey(),
    externalId,
    progress: events,
    receipt,
    payment,
    auditSha256,
    audit: result,
    privateKeysPersisted: false,
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({
    error: error instanceof Error ? error.message : 'Unknown MPP demo failure',
    transactionHash: transactionHash ?? null,
    nextAction: transactionHash ? 'Check this Testnet hash before any retry.' : 'No confirmed payment hash was returned.',
    privateKeysPersisted: false,
  }, null, 2));
  process.exitCode = 1;
} finally {
  Mppx.restore();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
}