import { rpc } from '@stellar/stellar-sdk';
import { SOROBAN_RPC_URLS, STELLAR_TESTNET } from '@stellar/mpp';
import { verifyStellarCharge } from '../payment-proof.mjs';

const [transactionHash, payer, recipient, amountXlm] = process.argv.slice(2);
if (![transactionHash, payer, recipient, amountXlm].every(Boolean)) {
  console.error('Usage: npm run verify -- <transaction-hash> <payer-G-address> <recipient-G-address> <amount-XLM>');
  process.exitCode = 2;
} else {
  try {
    const server = new rpc.Server(SOROBAN_RPC_URLS[STELLAR_TESTNET]);
    const transaction = await server.getTransaction(transactionHash);
    console.log(JSON.stringify(verifyStellarCharge(transaction, {
      transactionHash,
      payer,
      recipient,
      amountXlm,
    }), null, 2));
  } catch (error) {
    console.error(JSON.stringify({ error: error instanceof Error ? error.message : 'Read-only Testnet verification failed.' }, null, 2));
    process.exitCode = 1;
  }
}