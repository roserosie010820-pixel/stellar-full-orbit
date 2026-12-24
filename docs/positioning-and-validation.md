# OrbitPact: what is different, what is proven

**Positioning:** buyer-side reconciliation for itemized, metered tool/API work. The defensible claim is *evidence continuity*, not a novel overlap detector and not a claim that no other Stellar project does this.

## The evidence path

1. **Buyer context:** a locally reproduced work/quote report is fingerprinted with its input and deterministic step outputs.
2. **Provider statement:** the provider key signs a versioned usage statement tied to those outputs. Altered or incompatible evidence is rejected.
3. **Dispute without erasure:** a later signed correction is linked to the original run; the first version remains available and held until a separate acceptance decision.
4. **Exact Stellar settlement:** the close transaction is bound to the accepted report. The temporary task account's `preAuthTx` signer is restricted to that exact close. Completed steps map to operations; refund and account merge are not service fees.
5. **AP review:** invoice rows are checked against buyer-owned evidence and operation references. A human can explicitly record exact whole claims in a separate local register and replay a next-period conflict.

This chain is useful only when the buyer has a trustworthy expected-work record, the provider emits signed itemized usage, and bills expose comparable lines. It does not prove that a service output was good or that repeated work was unauthorized.

Version 0.9.1 adds a self-contained Payment Inspector for claims against Testnet classic payment operations, including a standalone no-order path and a local Stellar SDK envelope check. Its concrete extras are an independent buyer-supplied payee check and opt-in coverage limited to payments sent to that payee. A pinned MCP mode makes this same read-only review available to an agent for one invoice and transaction selected by a person before launch; tool arguments cannot change the files, hash or recipient. It still asks a person to resolve exceptions; it does not prove vendor identity or service delivery. See [the Inspector guide](inspector.md) and [MCP mode](mcp.md#pin-one-live-payment-review).

## What the baseline experiment really says

Run `node scripts/compare.mjs` or `npm run judge`. The committed comparison makes seven nonempty subsets of one synthetic three-operation bill and pairs them into 28 cases. Ground-truth overlap is calculated from known operation membership before the audit.

- CSV-field grouping and OrbitPact's operation-overlap check both catch 22/22 overlaps, miss 0, falsely flag 0/6 clear pairs, and correctly clear 6/6 non-overlaps.
- Identical-file hashes and total-only checks do worse on this fixture. These are small synthetic cases—not a general benchmark, real-world detection rate, vendor comparison, or savings evidence.
- A spreadsheet with reliable operation references can implement the same join. OrbitPact's proposed added value is checking the source/authorization chain and preserving an explicit review/replay path, not superiority on the join itself.

**Differentiation status:** plausible workflow twist, not verified market uniqueness. Target teams have not yet validated that the combined workflow is worth adopting.

## Three-minute reviewer test

Use synthetic defaults. No wallet, login, new payment, or online lookup is needed.

1. Start `npm run demo`; open **Receipt → Try a payment hold**. Both totals are 0.30 XLM, yet the signed details show a repeated validation charge and an underpriced ranking step. Ask: would total-only approval catch this?
2. Download the dispute, request the local correction, and inspect both versions. Confirm the original remains and no buyer payment was created.
3. Open **Batch → Reissued bill**. Each file matches alone; together they claim the same three operations (0.60 billed against 0.30 signed). Tracing is optional and read-only; it can fail when Horizon is unavailable.
4. Assume the issuer confirms a copied file, exclude it explicitly, export the review JSON, restore it, and replay the JSON. If time permits, record the synthetic first period and inspect the next-period collision. This record stays local.
5. Read the limits and distinguish historical Testnet artifacts from customer adoption.

Expected interpretation: a structured evidence trail and review aid—not an automatic fraud verdict, proof of purchase authorization, guarantee of service quality, or replacement for AP/ERP controls.

## Proof, limits, and next experiment

- Behavior: [judge checklist](acceptance.md), [batch walkthrough](batch.md), [provider statement format](provider.md), [MCP boundary](mcp.md), and automated tests (`npm test`).
- Stellar artifacts: historical synthetic Testnet transaction hashes and archived responses are in the root README. The core uses classic payments. A [separate MPP charge](../mpp-agent/README.md) invokes the existing native asset contract for one fixed synthetic audit. OrbitPact deploys no custom Soroban contract.
- Adoption: no real user test, customer, pilot, revenue, production provider connection, or measured savings. Automated browser runs are not user evidence.
- Not implemented: a hosted MPP API for arbitrary invoices, x402, ZK verification, a smart-account contract, RWA, cross-chain settlement, authenticated multi-user storage, or ERP integration.
- Next highest-value action: run one [consented usability session](pilot-validation.md) with an AP/procurement/FinOps practitioner who reviews itemized metered-service invoices. The scripted paid audit demonstrates protocol behavior, not buyer demand.
