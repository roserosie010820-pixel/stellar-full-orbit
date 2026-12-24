import { isDeepStrictEqual } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';
import { Asset, Keypair, Networks, rpc } from '@stellar/stellar-sdk';
import { Receipt } from 'mppx';
import { Mppx } from 'mppx/client';
import { stellar } from '@stellar/mpp/charge/client';
import { NETWORK_PASSPHRASE, SOROBAN_RPC_URLS, STELLAR_TESTNET, XLM_SAC_TESTNET } from '@stellar/mpp';
import { createMppAuditServer } from './server.mjs';
import { verifyAuditAttestation, verifyMppReceipt, TESTNET_CHARGE_XLM } from '../src/mpp-attestation.mjs';
import { verifyStellarCharge } from './payment-proof.mjs';
import { pinCharge } from './pin-charge.mjs';
import { sampleAudit } from './audit.mjs';

if (process.argv.length !== 3 || process.argv[2] !== '--pay-testnet') {
  throw new Error('Payment disabled. For offline replay run npm run demo.');
}

if (NETWORK_PASSPHRASE[STELLAR_TESTNET] !== Networks.TESTNET || XLM_SAC_TESTNET !== Asset.native().contractId(Networks.TESTNET)) {
  throw new Error('The demo is not configured for Stellar Testnet XLM.');
}

async function fundWithFriendbot(keypair) {
  const url = new URL('https://friendbot.stellar.org/');
  url.searchParams.set('addr', keypair.publicKey());
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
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
  const expectedAudit = await sampleAudit();
  await fundWithFriendbot(payer);
  await fundWithFriendbot(recipient);
  server = createMppAuditServer({
    recipient: recipient.publicKey(),
    providerKeypair: recipient,
    secretKey: randomBytes(32).toString('base64url'),
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Local Testnet service did not start.');

  const client = Mppx.create({
    polyfill: false,
    onChallenge: pinCharge({ recipient: recipient.publicKey(), externalId }),
    methods: [stellar.charge({
      keypair: payer,
      mode: 'push',
      onProgress(event) {
        events.push(event.type);
        if (event.type === 'confirming' || event.type === 'paid') transactionHash = event.hash;
      },
    })],
  });

  const response = await client.fetch(`http://127.0.0.1:${address.port}/audit/${externalId}`, { redirect: 'error' });
  if (!response.ok) throw new Error(`MPP audit request failed (HTTP ${response.status}).`);
  const result = await response.json();
  if (!transactionHash) throw new Error('MPP completed without a transaction hash.');
  if (result?.schema !== 'orbitpact-mpp-paid-audit/1' ||
      !isDeepStrictEqual(result.audit, expectedAudit)) {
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
  const attestationVerification = verifyAuditAttestation(result.attestation, {
    provider: payment.recipient,
    requestId: externalId,
    audit: result.audit,
  });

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
    attestation: result.attestation,
    attestationVerified: attestationVerification.verified,
    auditSha256: attestationVerification.resultSha256,
    audit: result.audit,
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
  if (server?.listening) await new Promise(resolve => server.close(resolve));
}