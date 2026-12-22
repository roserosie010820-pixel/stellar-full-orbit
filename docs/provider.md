# Provider integration and trust boundaries

**What this solves.** A buyer of a deterministic, metered tool can compare a service statement against a job they actually requested, before they sign. A finance reviewer can later check a separate invoice against individual payment operations, not just a total. In the sample, both the wrong and right bill total 0.30 XLM. The vendor name on a supplier quote is **not** the provider of the analysis tool.

| Control | Detects in the supplied examples | Does not establish |
|---|---|---|
| Compare totals only | 0.65 vs 0.30 | Which line is wrong; offsetting errors |
| Check a provider signature | A changed amount or an unrecognized key when pinned | That a properly signed bill is correct |
| Recompute the job and match events | A duplicate 0.05 and a 0.05 shortfall, even at equal totals | That a business is legitimate or the quotes true |
| Match an approved Stellar plan and read Horizon | Recipient, item amounts, refund, fees and task close | Work quality, customer demand or a recoverable escrow |

This is a local reference implementation. There is one known tariff, one job per bill and one charge per executed tool. Both sides share the same deterministic calculation code: independent runs catch file disagreements but not a shared business-rule bug. Recomputing is practical for this small example; non-replayable AI outputs need a different acceptance policy. The operator and local filesystem are trusted. Do not host this unauthenticated workspace for other users.

## Try a detached check

Start with a [buyer request](../examples/order.json) and a [separately generated signed response](../examples/provider.json). The expected public key for **only this fixture** is `GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2`. Use a separately authenticated key in a real integration, never whatever the reply says. Neither the key nor either file here is a customer identity.

```sh
node scripts/usage.mjs examples/order.json examples/provider.json GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2
node scripts/usage.mjs examples/order.json examples/provider.json GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2 --correction
```

Run separately. Exit **2** is the expected first result (authentic, disputed); **0** is the second (linked correction matches). **1** is invalid input or verification failure. Both results have `authorization:false` and `online:false`. The CLI verifies the supplied revision; it never changes local orders.

In the browser use **Invoices → Open files → Before payment: check signed usage**. Enter the pinned address above and select the two example files. Inspect the original, then **Check signed correction**. Changing either file or the pin clears the result. The local API accepts the same data as `{order,response,provider,correction}` at `POST /api/usage` with JSON and `X-OrbitPact: 1`. This path cannot create orders, sign a buyer transaction, store imported data or submit a payment.

## Check a later reply

A buyer can keep the first signed bill, return only disputed rows and verify a later correction without trusting a replacement copy of the original. The following **fixture** splits the two existing `provider.json` statements into an [original](../examples/original-only.json) and a [standalone reply](../examples/reply.json); their timing is not evidence of a real vendor exchange.

```sh
node scripts/usage.mjs examples/order.json examples/original-only.json GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2 --dispute
node scripts/usage.mjs examples/order.json examples/original-only.json GD4MJIKCMB5DTF64YBOHQ7TNVK2YCT2EVYBAI32FAGFPA4PDGGT4FMZ2 --reply examples/reply.json
```

Run separately. The first exits **2** and emits `orbitpact-dispute/1` with order ID, provider, original fingerprint, currency, `authorization:false` and only the findings. It is an unsigned request, not evidence of buyer identity. It still reveals billing details. The second exits **0** only for a verified correction. A reply contains exactly `charges` and `signature`, never a new provider, order, event list or selected revision. Pass it as `reply` to the same `/api/usage` endpoint instead of `correction:true`. A mismatched reply fails; no local order is changed.

**Browser:** Invoices → Open files → Before payment: check signed usage. Use the public pin above, `order.json` and `original-only.json`. Select **Check locally**, inspect the dispute, then **Add later reply JSON** → `reply.json`. This only checks the files. For a new local exchange instead, retain **Provider JSON** *before* requesting a correction, **Request + quotes**, the demo public key, then **Reply only** after the proposal. Never share source quotes as a dispute note.

## Two-turn local provider

The Receipt exercise runs a fresh [provider process](../scripts/provider.mjs) under the local server. Its first response has one signed original. After **Request correction**, the server reconstructs the disputed rows from its saved order. The worker compares them with its own execution log, signs the recorded usage (not requested prices) and exits. Both sides use the same tariff and matching code. This is an actual local message exchange, **not** an independent merchant or a remote integration. `npm run judge` exercises it without writing history.

- The buyer [appends](../src/dispute.mjs) the reply only if the signature, predecessor and replayed work match. The original remains active until the user accepts the specific proposal fingerprint. Local acceptance is not a buyer signature. Inspect both fingerprints under **Signer & usage events**. The exercise is never eligible for settlement in this workspace.
- Up to four outstanding exercises per server. Request within five minutes; reopening History does not extend that window. If the process or server stops before replying, the original stays on hold; start a new exercise. A saved proposal survives restart. Retrying a request before acceptance retrieves the saved proposal, not another signature. The linked signature proves a relationship, not the time of signing.

## Issuing new statements

[The reference service](../scripts/provider.mjs) reads one UTF-8 JSON request on stdin and writes one JSON response to stdout. No secrets, paths or flags are required. For an independently generated example run `node --input-type=module -e "import {readFileSync} from 'node:fs';process.stdout.write(readFileSync('examples/order.json'))" | node scripts/provider.mjs` from the repository root. The signer is new each time, so the public fixture pin will **not** match. A disposable tool address is not a trusted identity. This is a format demonstration rather than vendor enrollment.

- **Request:** a lowercase UUID in `id`, the quote CSV string in `csv`, a decimal XLM string in `cap`. The local test switch `scenario` defaults to `clean`. `retry` deliberately repeats the first fee; `offset` adds a duplicate and lowers another line by the same amount. This switch does not change the buyer's pricing, events or authorization policy. No raw buyer report, plan or expected bill is sent to the tool. Input limit 220,000 bytes including JSON escaping, maximum 32 KiB of CSV.
- **Response:** `provider` is a Stellar G-address, `events` contains `{id,outputHash}` in execution order, `statements` contains one or two `{charges,signature}` objects. Each successful step emits exactly one event identified by `<order UUID>/<tool>` within the provider. Charges reference `{eventId,amount}`; positive canonical XLM strings only (`0.1`, not `0.10`). A charge references an event; a duplicated charge is **not** another completed event. Up to 80 charges per revision. Use compact UTF-8 JSON under 32 KiB. The reference service emits no raw quotes. Output and report hashes are not anonymization.
- **One-shot replacement:** for the stdin CLI and ordinary quote reviews in the explicit error modes the reference worker issues the original and one linked correction in the same response, then exits. This is not live vendor negotiation. In-app acceptance activates the verified second version, keeps the original and invalidates the earlier approval fingerprint. It does not rerun the tool or pay. Uploaded files are audit-only. The full buyer proof contains private inputs; **Signer & usage events → Provider JSON** omits the quotes, **Request + quotes** includes them.

## Implement the same format

1. The buyer recomputes the report with [the exact v1 tariff and serialization](../src/quotes.mjs). The report digest is the SHA-256 hex of UTF-8 `JSON.stringify` on this constructed object; order and exact CSV text, including line endings, matter. For portability reuse the reference function. The tool signs a compact array of primitives, not an arbitrary JSON object or a transaction. See [the message encoder and verifier](../src/meter.mjs).
2. Each message is the UTF-8 result of `JSON.stringify(["orbitpact-usage/1","Stellar Testnet",provider,reportHash,eventPairs,previous,chargePairs])`. Event pairs are `[id,outputHash]`, charge pairs `[eventId,amount]`. `previous` is `null` initially, then the original approval fingerprint. Use the Stellar SDK's `signMessage` / `verifyMessage` ([SEP-53](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md)), with a standard base64 signature. The approval fingerprint is the SHA-256 hex of UTF-8 `JSON.stringify(["orbitpact-approval/2",messageText,signature])`.
3. Fail before payment on any signature, event, output, amount or recipient mismatch. [Matching](../src/match.mjs) gives each expected item only one line. Prefer an exact match, otherwise the largest candidate. Overcharges and shortfalls are never netted. Check the sample: report digest `7fb56971a8ad9b147764be52ad737376b9fd46df5f5a9f4296984ccc32332c65`, disputed fingerprint `3f85373e43edba0f8c3254d66cba3df4788fb9da76440ac668bdd23da3f65a0a`, correction `bd95f6de18b6863952311a6124eb05ffa014afa64c72039ed181b272abb4c377`.
4. The browser's new local orders use `orbitpact-bundle/2`. Any payment pair must reference that approval fingerprint in both memos, with the bill signer as the payment destination. The older `orbitpact-bundle/1` uses the unextended report hash. The [v1 and v2 Testnet jobs](../README.md#testnet-reference) are independent. Neither pays the detached examples/order.json fixture. The numbers on a provider bill refer to revisions, not the bundle format. A signed envelope is not confirmation. Neither a detached report nor an MCP verdict is authorization.

## Follow the settled example

The [v2 receipt](../evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json) contains the original and replacement signatures from `GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325`. The buyer verified a 0.05 duplicate and a 0.05 shortfall on the original. The same local provider pre-signed a correction, not a second execution. Only the accepted version was submitted. `npm run judge` reconstructs both revisions and verifies that the transaction builder rejects the first. `npm run judge -- --online` also looks up the signed transactions and five close operations. The default web server cannot pay. The provider identity is disposable, not a commercial integration.

Across buyer records, [batch review](batch.md#when-different-payments-cover-identical-work) can flag identical complete step results. This does not identify a shared business, detect partial reuse or decide that a repeat was improper.

Usage-event identity and duplicate handling are familiar patterns; see the [CloudEvents identity convention](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md#id) and [Stripe's usage-recording guidance](https://docs.stripe.com/billing/subscriptions/usage-based/recording-usage-api). These are context, not integrations, endorsements or evidence of demand. The demonstrated difference is checking signed charges against reproducible events and then the individual Stellar operations. Cross-period matching is a confirmed, workspace-local JSON reference register—not a hosted/shared ledger or proof against changes by the machine owner. There is no external billing/ERP connection, vendor directory, provider agreement or customer trial.
