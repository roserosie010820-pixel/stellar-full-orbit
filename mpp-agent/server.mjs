import { createServer } from 'node:http';
import { Mppx, Store, stellar } from '@stellar/mpp/charge/server';
import { XLM_SAC_TESTNET } from '@stellar/mpp';
import { createAuditAttestation, isRequestId, TESTNET_CHARGE_XLM } from '../src/mpp-attestation.mjs';
import { sampleAudit } from './audit.mjs';

async function writeWebResponse(response, res) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

export function createMppAuditServer({ recipient, providerKeypair, secretKey } = {}) {
  if (typeof recipient !== 'string' || !/^G[A-Z2-7]{55}$/.test(recipient)) {
    throw new Error('A Testnet recipient public key is required.');
  }
  if (!providerKeypair?.canSign?.() || providerKeypair.publicKey() !== recipient) {
    throw new Error('The audit signing key must be the same account as the MPP recipient.');
  }
  if (typeof secretKey !== 'string' || secretKey.length < 32) {
    throw new Error('An in-memory MPP challenge key is required.');
  }

  const mppx = Mppx.create({
    secretKey,
    methods: [stellar.charge({
      recipient,
      currency: XLM_SAC_TESTNET,
      network: 'stellar:testnet',
      store: Store.memory(),
    })],
  });

  return createServer(async (req, res) => {
    const match = /^\/audit\/([^/]+)$/.exec(req.url ?? '');
    if (req.method !== 'GET' || !match || !isRequestId(match[1])) {
      res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
      res.end('{"error":"Not found"}');
      return;
    }

    try {
      const request = new Request(`http://127.0.0.1${req.url}`, {
        method: 'GET',
        headers: new Headers(req.headers),
      });
      const result = await mppx.charge({
        amount: TESTNET_CHARGE_XLM,
        description: 'OrbitPact synthetic invoice audit',
        externalId: match[1],
      })(request);
      if (result.status === 402) {
        await writeWebResponse(result.challenge, res);
        return;
      }
      const audit = await sampleAudit();
      const attestation = createAuditAttestation({
        providerKeypair,
        requestId: match[1],
        audit,
      });
      await writeWebResponse(result.withReceipt(Response.json({
        schema: 'orbitpact-mpp-paid-audit/1',
        audit,
        attestation,
      })), res);
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end('{"error":"The Testnet audit request could not be completed."}');
    }
  });
}