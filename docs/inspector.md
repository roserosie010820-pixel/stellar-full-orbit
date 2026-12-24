# Payment Inspector · 0.10.0

OrbitPact’s Payment Inspector checks itemized invoice claims against classic Stellar Testnet payment operations. It works without an OrbitPact order. It is a review aid: matching payment fields cannot prove that work was delivered, that a buyer authorized it, or that a bill is genuine.

## Try it

1. Open [`../inspector.html`](../inspector.html) from a trusted checkout. No Node process, wallet, login, or payment is needed.
2. Compare **A · Reissued bill** with **B · Second run**. Each pair bills 0.60 XLM. In A, both invoices cite the same three payment operations. In B, they cite six distinct operations, while the signed sample outputs recur. The second case asks for a procurement explanation; it does not prove that the second execution was unauthorized.
3. Choose **C · Your evidence** to enter a successful Testnet transaction hash and an independently sourced CSV. Or open the full app with `npm run demo` and visit `http://127.0.0.1:4173/inspector` for server-side transaction-envelope validation.

The bundled bills and service scenario are synthetic. The transaction examples are historical Testnet records created during the hackathon. Neither is a customer purchase or a real user trial.

## CSV format

UTF-8, at most 128 KiB and 200 data rows. One row represents one whole classic payment operation. A file is checked against one loaded transaction; if a bill spans multiple transactions, review each transaction separately and preserve the separate exports. Quoted fields, embedded commas, multiline cells, notes and spreadsheet formulas are intentionally not accepted.

```csv
invoice_id,settlement_tx,op_1based,from,to,asset,amount
INV-1042,4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6,1,GBXRXJJMKAPSZBSZAPQD3TL6Y4BGUFQ75WQ5FHWK2ZMKDVPEUVLAYJXT,GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325,XLM,0.05
```

This valid-format line comes from a synthetic invoice and historical Testnet example; it is not a real customer bill. Operations are 1-based. Leave `op_1based` blank only when the remaining payment fields identify exactly one operation. Ambiguous rows are not assigned greedily. Amounts use decimal XLM units with up to seven places and are compared as integer stroops. Assets must be `XLM` or `CODE:G...issuer`, so two issued assets with the same code remain distinct.

A narrow set of familiar export labels is accepted: `InvoiceId`, `x_StellarTransaction`, `x_StellarOperation`, `x_StellarFrom`, `x_StellarTo`, `BillingCurrency`, and `BilledCost`. This is a column-name convenience, **not FOCUS implementation or certification**. `BillingCurrency` must still identify a supported Stellar asset (`XLM` or `CODE:G...issuer`); arbitrary fiat conversion is not done.

## Review controls

- **Payment reference** lists the transaction’s classic payments. Its reserved invoice ID `REFERENCE` is marked as reference-only when imported, so a table generated from the payment cannot certify itself as an independent invoice.
- **Expected recipient** optionally pins the payee to an address copied from a buyer-controlled purchasing record. A correct invoice/payment match to a different payee is still flagged. This is an operator-supplied check, not identity verification.
- **Full coverage** requires that recipient pin. It finds classic payment operations in the loaded transaction sent to that address with no invoice row. It does not classify a missing row as underbilling or loss. Payments to other recipients, including a buyer refund, are outside that selected scope.
- Duplicate references mark every competing invoice row. Different assets or issuers are reported separately; amounts are never netted across assets. A discrepancy is a review prompt, not a fraud verdict.
- JSON, CSV, text memo and print exports record the source mode and unresolved limitations. Review exports before sharing because invoice IDs link to public payment records.

## Review Desk import

Start from the repository root or static homepage; the Review Desk is the default. Import CSV, paste CSV/TSV or type one row. It projects provider exports into exactly seven fields without trusting their totals, payment data to fill invoice fields, formulas or free-text descriptions:

| Field | Requirement |
|---|---|
| `invoice_id` | 1–48 letters, digits, `.`, `_`, `-`; starts with alphanumeric |
| `settlement_tx` | Successful Stellar Testnet hash, 64 lowercase hex characters |
| `op_1based` | Optional classic payment operation index, 1–100 |
| `from` / `to` | Independently sourced ordinary payer/payee G-addresses |
| `asset` | `XLM` or `CODE:G…issuer` |
| `amount` | Positive decimal, at most 7 places |

English/Chinese known header aliases and reordered columns are supported. Each source line represents one row; multi-line quoted cells, duplicate aliases, hidden characters, formulas in selected numeric fields and more than 200 rows/128 KiB are rejected. Supplier extras are discarded. A value needed to identify a payment must come from an independent invoice record; a reference-only projection is not independent billing evidence.

`examples/finance-export.csv` is deliberately incomplete: it lacks an independently recorded payer and fails closed. `examples/inspect-repeat.csv` and `examples/inspect-separate.csv` contain synthetic, independently structured fixtures. Import separately, then **Add invoice** to compare them. A payee address for full coverage is another buyer-provided assertion, not identity verification. Coverage is limited to the supplied transaction set; matching rows do not establish delivery or authorization.

## Evidence modes

| Entry point | What is checked | What it does not establish |
|---|---|---|
| `inspector.html` opened as a local file | Direct Horizon Testnet transaction and complete operation fields; local comparison with the CSV | Signed XDR envelope validation, invoice authenticity, authorization, delivery, or present-day business context |
| Local app at `/inspector` | The same operation comparison plus Stellar SDK validation that Horizon’s classic payment fields agree with the transaction envelope | Invoice authenticity, authorization, delivery, or any right to move funds |
| `npm run inspect -- --online HASH invoice.csv --csv` | Same local-server SDK envelope check and a row-level CSV report | The same limits as `/inspector` |
| `npm run inspect -- --example repeat` / `separate` | Recomputed example comparison from bundled signed fixtures and archived Testnet evidence | Fresh Testnet inclusion or real purchases |

The browser lookup is read-only and starts only after the user submits a transaction hash. The portable page sends that hash to Horizon; the local app accepts only the hash at `/api/inspect`. The invoice file is processed locally and is not sent with the lookup. On network or evidence failure the page clears prior results rather than retaining a stale verified state.

## Scope limits

- Stellar **Testnet** only. No Mainnet lookup, wallet connection, signing, settlement, Soroban contract ID, or payment action.
- Supports ordinary G-address classic `payment` operations, native XLM and issued classic assets, up to 100 operations per transaction. It rejects muxed-address payments, path payments, contract-token transfers and transactions with missing/incomplete operation pages.
- One transaction per CSV review. This Inspector is not an ERP connector, PDF parser, currency converter, vendor identity service, general accounting package, or replacement for procurement and AP controls.
- Horizon is an external data source; availability and Testnet history retention can change. A browser-only Horizon match checks reported fields. The local SDK path additionally checks the envelope. Neither establishes why the payment occurred.
