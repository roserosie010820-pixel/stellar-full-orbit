# Verify a Stellar MPP audit charge

**Question:** can accounts payable verify a result returned to a paying script without paying twice? The recorded buyer paid a separate **0.01 Test XLM** for one deterministic invoice check. The audit itself says **do not auto-approve**. OrbitPact uses synthetic invoices and local demo accounts, not an external auditor, customer, real purchase or production API.

## Reviewer path — no new payment

From the **repository root** use Node 22.12+ and the root dependencies (`npm ci --ignore-scripts`, or the [one-command app](../README.md#how-to-run)). No optional package installation needed for any check below.

```sh
npm run proof:mpp
```

Or open [Batch → Same total](http://127.0.0.1:4173/#paid-audit) after starting the app. **Verify offline** runs the same local checks. Exclude an invoice and the sample result disappears. The browser has no MPP payment command.

- **Offline**: [replay code](../src/mpp-proof.mjs) verifies the payer’s signature over the Testnet transaction hash, one authorized native `transfer`, its event, and the operation result. It matches the receipt references and verifies the payee signature over the request and result digest. It recomputes the report from the [signed plan](../evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json), [first invoice](../examples/checks.csv) and [second invoice](../examples/checks-again.csv). The local review ID pins the input set even if different invoice bytes produce identical summary figures. This is **not** proof of ledger inclusion.
- **Horizon**: `npm run proof:mpp -- --horizon` also checks a live Testnet transaction. It compares the signed envelope, successful result, network fee, source and ledger. For this native transfer, replay encodes the void return value and archived contract event as `InvokeHostFunctionSuccessPreImage` and compares its SHA-256 to the operation result. No Horizon event feed is required.
- **Soroban RPC**: `npm run proof:mpp -- --online` also checks the signed envelope, successful result and raw event with `getTransaction`. It sends only the fixed transaction hash, not the invoices or audit. On a network requiring a previously configured proxy, see the [root instructions](../README.md#optional-windows-proxy) and run `node --use-env-proxy scripts/mpp-proof.mjs --online` with a supported Node release.

Each online command runs the offline checks first, then requires the selected live source to agree. A timeout or pruned record is not a pass. Neither mode submits a transaction or rewrites evidence.

## What was signed?

[Archived evidence](evidence/mpp-payment-proof.json) · [Stellar Testnet transaction](https://horizon-testnet.stellar.org/transactions/1e6c19bbf0579c60d28fb2b13252d5eb7d6e90fb4975ea49efe02dfd2c7029f2)

| Field | Recorded value |
|---|---|
| Transaction | `1e6c19bbf0579c60d28fb2b13252d5eb7d6e90fb4975ea49efe02dfd2c7029f2` |
| Ledger | `6402007` · December 23, 2026 UTC |
| Fee paid to the audit service | 100000 stroops (0.01 Test XLM), separate from the 6942-stroop network fee |
| Existing XLM Stellar Asset Contract | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Request UUID | `f76c9035-3e60-42b5-9b8a-27cbf5b1f4c3` |
| Audit result SHA-256 | `154370dfe877b7c35b0ec3d694178cce9db78f1ddbc14f836ef8fef7dbb17ed1` |
| Invoice check | 0.30 XLM billed and 0.30 signed, yet 0.15 excess and 0.15 short. Operations 1 and 2 are claimed twice; operation 3 is missing. |

The **payer** signed the transfer. The **payee** separately signed the five UTF-8 fields `schema`, `network`, `provider`, `requestId`, `resultSha256` joined by LF without a trailing newline. [The implementation](../src/mpp-attestation.mjs) recursively sorts JSON object keys, preserves array order and hashes the compact JSON representation of `audit`. The receipt itself is unsigned. It links the transaction and request by reference, not by a payee signature over the transaction. The payee signature does not cover the fee, payment hash, local review ID or input files. The event contains neither the request UUID nor the audit digest. This proves neither a vendor’s real identity nor service delivery, purchase authorization or business adoption.

## Optional adapter development

The root runs SDK 17.5.0. The isolated adapter locks `@stellar/mpp` 0.7.1, SDK 15.1.0, `mppx` 0.6.29 and `viem` 2.55.0. The adapter imports the root batch engine, so install root dependencies first. The root tests select `test/*.test.mjs`; this optional suite is separate. From the repository root:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm --prefix mpp-agent ci --ignore-scripts --no-audit --no-fund
npm --prefix mpp-agent test
npm --prefix mpp-agent run demo
```

The tests include a loopback HTTP 402 challenge, pinning the requested network, currency, recipient, base-unit amount, request UUID and signed push mode before credential creation. The test stops before a payment credential. The adapter’s `demo` is the same **offline** replay. Neither tests nor CI fund accounts or pay. The SDK 15 dependency tree can report a deprecation notice for `@stellar/stellar-base`.

**Optional write — skip for judging.** Only `npm --prefix mpp-agent run pay:testnet` runs the MPP payer. It creates two random in-memory identities, requests Friendbot funding and attempts one 0.01 Test XLM charge plus network fees. The service is bound to loopback, serves a fixed sample and uses an in-memory challenge store. It does not take arbitrary customer invoices or use an LLM. A successful run prints a receipt, independent transfer check and payee-signed audit. It does not replace the checked-in archive. The payment path has no automatic retry. The stored transaction predates the additional client-side challenge pin and explicit write switch; those guards have been checked offline, not with a second transfer.

If a payment attempt fails after a hash appears, **check the hash before retrying**. The adapter also has a read-only transfer-only check for another recorded charge: `npm --prefix mpp-agent run verify -- <transaction-hash> <payer-G-address> <recipient-G-address> <amount-XLM>`. It checks the event, not the signed audit. Do not use Mainnet credentials or real funds.
