import { STELLAR_TESTNET, XLM_SAC_TESTNET } from '@stellar/mpp';
import { parseXlm } from '../src/accounting.mjs';
import { TESTNET_CHARGE_XLM, isRequestId } from '../src/mpp-attestation.mjs';

// mppx calls onChallenge BEFORE credential creation. A post-payment receipt
// check alone would be too late to enforce the caller's budget and destination.
export function pinCharge({ recipient, externalId }) {
  if (!isRequestId(externalId) || !/^G[A-Z2-7]{55}$/.test(recipient)) throw new Error('Invalid charge pin.');
  let used = false;
  return async ({ method, intent, request }, { createCredential }) => {
    const details = request?.methodDetails;
    if (used || method !== 'stellar' || intent !== 'charge' || details?.network !== STELLAR_TESTNET ||
        request.currency !== XLM_SAC_TESTNET || request.recipient !== recipient || request.externalId !== externalId ||
        request.amount !== parseXlm(TESTNET_CHARGE_XLM).toString() || details.feePayer ||
        !Array.isArray(details.credentialTypes) || !details.credentialTypes.includes('signedHash')) {
      throw new Error('Refused before signing: expected one pinned Testnet XLM audit charge.');
    }
    used = true;
    return createCredential();
  };
}
