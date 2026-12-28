# OrbitPact

**The signature was valid. The total was right. Would you pay this bill?**

A procurement team buys a supplier comparison from a metered tool. The tool charges twice for validation and undercharges for ranking. The two mistakes cancel out at **0.30 XLM**. OrbitPact checks the work before payment, then gives accounts payable a way to trace each charge to a Stellar operation.

The original bill was held locally. **Only its signed correction was paid on [Stellar Testnet](https://horizon-testnet.stellar.org/transactions/4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6).** The provider received 0.30 test XLM, the buyer received 0.10 back, and the temporary account closed. The supplier quotes, provider and billing mistakes are synthetic. No goods were purchased.

**[Open the live Review Desk](https://roserosie010820-pixel.github.io/stellar-full-orbit/)** · [Try the portable desk](review.html) · [Run the local Stellar workspace](#how-to-run) · [Watch the 2:30 OrbitPact 0.11.0 walkthrough](evidence/OrbitPact-0.11.0-demo.mp4) · [English captions](evidence/OrbitPact-0.11.0-demo.en.srt) · [中文字幕](evidence/OrbitPact-0.11.0-demo.zh-CN.srt)

Start with **Import invoices**, **Paste rows**, or **Enter a line**. The optional synthetic exercise illustrates why two bills can share one payment. Existing signed-bill, supplier quote, batch, cross-period and MPP tools remain available under **Tools** or the local workspace. The prior 0.9.2 video documents the former homepage and is not a recording of this Review Desk; do not use it to claim the current screen.

[Review Desk · desktop](evidence/review-desk-home-1440.png) · [Invoice-to-payment trace](evidence/review-desk-duplicate-map.png) · [Mobile](evidence/review-desk-mobile.png).

## Who this is for—and the actual difference

OrbitPact is a buyer-side review tool for accounts-payable, procurement, or FinOps teams checking itemized bills from metered tools and API services. A provider can issue the signed usage statement; the buyer still owns the expected-work record and decides what to accept.

The point is **not a better duplicate-detection formula**. In the checked-in 28-pair synthetic comparison, simple CSV-field grouping catches the same overlaps as OrbitPact. The product twist is connecting buyer-approved work and output hashes → provider-signed usage and linked correction → invoice lines → exact Stellar close operations → explicit cross-period claim review. See [the evidence map and honest comparison](docs/positioning-and-validation.md).

**Review in one minute:** open `inspector.html` and switch from **A · Reissued bill** to **B · Second run**. Same total, different question: did the supplier reuse a payment, or was the work run twice? No installation needed. For the signed correction, follow the [three-minute walkthrough](docs/positioning-and-validation.md#three-minute-reviewer-test).

**What if a machine paid for the audit itself?** Start the [local app](#how-to-run), open [Batch → Same total](http://127.0.0.1:4173/workspace#paid-audit) and choose **Verify offline**. Check a separate 0.01 Test XLM [MPP audit fee](#verify-a-paid-audit-without-paying-again), the payee’s signed answer and the original invoice calculation. A valid receipt still does **not** approve the bill.

The settlement demo uses a temporary Stellar account with a `preAuthTx` signer restricted to one exact close transaction. The cross-period register is local, not shared or tamper-proof. This Testnet prototype has **no real user trial, customers, measured savings or production deployment**. No LLM, x402, escrow or custom Soroban contract is required or claimed.

## Review Desk · start with an invoice

The static site opens a self-contained invoice review desk. Import one or more UTF-8 CSVs, paste a spreadsheet, or enter a single line. It accepts seven independent fields: invoice ID, successful Stellar Testnet transaction hash, optional 1-based operation, payer G-address, payee G-address, asset and positive amount. Extra supplier columns are discarded. It does not invent the payer, payee, work performed or transaction from another field. Files are limited to 128 KiB and 200 lines; quoted fields may not contain embedded record line breaks. English and Chinese headers are supported. See [the supported fields and examples](docs/inspector.md#review-desk-import).

All invoice rows stay in the browser. A matching bundled archive can be checked offline. For other hashes, a person must opt in before the portable site sends only the listed hashes to Horizon. A lookup error fails closed; it never substitutes an archived answer. The static site checks public Horizon payment fields. Under `npm run demo`, the local Review Desk also checks each transaction against its signed Stellar envelope. Both paths are read-only and support classic payments between ordinary G accounts—not Soroban contract transfers or multiplexed addresses.

The report separates shared payment references from duplicate transactions or losses. Complete-coverage totals appear only if you supply an independently obtained expected payee; scope is limited to the listed transactions. Nothing here proves a real invoice, work delivery, authorization or business loss. Current Testnet fixtures and invoice values are explicitly synthetic. No customers, production use or human trial are claimed.

## Other product paths

**Before payment**, open [`receipt-lab.html`](receipt-lab.html) for the synthetic signed-usage and correction exercise. It is not a substitute input to Review Desk: usage exports lack an independent payer and payee. The local app offers Receipt, Quotes, Batch, Invoices, History, Verification and a saved MPP audit replay.

**Payment Inspector** at [`inspector.html`](inspector.html) remains a standalone single-transaction and controlled-case review tool. It accepts an independently sourced hash/CSV and explains its public-Horizon limitations. For invoice review start at Review Desk instead.

**Historical recording:** [`OrbitPact 0.9.2 · 2:30 demo`](evidence/OrbitPact-0.9.2-demo.mp4) · [English captions](evidence/OrbitPact-0.9.2-demo.en.srt) · [中文字幕](evidence/OrbitPact-0.9.2-demo.zh-CN.srt). This predates the current Review Desk UI; it must not be presented as a recording of the current version.

## How to run

Node.js 22.12+ and npm 10+ are needed for the full workspace. No wallet, user key, login, LLM or hosted database is needed. A standalone reviewer can open `review.html` without Node; its embedded CSP-pinned JavaScript and styles use no CDN or installation. From a fresh checkout, the one-command entry installs locked project dependencies if needed (with lifecycle scripts disabled) and starts the app:

```sh
npm run demo
```

Open the printed `http://127.0.0.1:4173/` address. It serves Review Desk first and exposes the other product at `/workspace`. The local server is loopback-only; review mode rejects payment. Stop it with Ctrl+C. On later runs, `npm run demo` starts without reinstalling existing dependencies. The optional historical signed-bill demonstration is still available from **Tools**.

To run the deterministic signed-plan comparison without a server, use these **synthetic fixture identities** and files:

```sh
npm run compare:plan -- evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json GB5MMKHGYAXXAUWERJHCPNDOU3MVXAQR3F4YJRFXTAH26CRK3NXIPB4E GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325 examples/equal-before.csv
npm run compare:plan -- evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json GB5MMKHGYAXXAUWERJHCPNDOU3MVXAQR3F4YJRFXTAH26CRK3NXIPB4E GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325 examples/equal-after.csv
```

The first comparison returns `2` (review needed); the second returns `0` (lines match this signed plan). Exit `1` means invalid input or proof. It makes no network request and cannot pay. Example outcomes are covered by `test/compare-plan.test.mjs`.

- `npm run check` checks generated-page drift, the invoice/HTTP regression cases, the judge, MCP and the archived MPP replay. The separately installed MPP adapter has its own test suite.
- `npm run build:site` builds `index.html`, keeps the previous public signed-split share links at `split.html`, and stages standalone Inspector and Receipt Lab pages for static hosting.
- Invoice checks make no API requests unless the operator explicitly selects Testnet lookup. Testnet lookup performs read-only checks; no settlement option is present in the Review Desk.

## Judge walkthrough

**A. Stop a bad bill.** Synthetic job, fresh local signatures, always unpaid.

1. **Receipt → Try a payment hold.** Four charges for three completed steps. Both totals are 0.30. Open **Signer & usage events** or export the proof: there is only one signed bill, not a prepared replacement. **Download dispute JSON** lists the two disputed rows without source quotes.
2. **Request correction** within five minutes. A separate local worker checks the dispute against its execution log, then signs a linked reply. The proposed bill has three matches. The original is **still on hold**. Expand **Original bill**, or use **Verify → Verify locally** to check the active revision.
3. **Accept signed correction.** Same job, signer and outputs; new fingerprint. Both versions stay in the export. No buyer payment was signed. This exercise cannot settle even in write-enabled mode. [Desktop](evidence/proposal-1440.png) · [Mobile](evidence/proposal-390.png) · [Recheck a later reply from files](docs/provider.md#check-a-later-reply).

**B. Trace the paid version.** Separate Testnet archive, synthetic business case.

4. **See archived payment → Review path → Check on Stellar.** Select each of the three mapped tool calls to compare original rows, the buyer-approved correction and its exact operation. Recheck the two transactions and five settlement operations on Horizon. Expand **Inspect hashes and return** to see which approval both memos bind. The archive starts unconfirmed; a failed recheck removes the live-confirmed state.
5. **Compare bills → V2 duplicate.** Two differently ordered files each match alone. Together they claim **0.60 against 0.30**. Trace an operation. If the issuer confirms a copy, exclude `v2-reissued.csv`, export the review JSON, restore the file, then replay the JSON. No file is silently discarded.
6. **Two payouts.** Still 0.60, but now six distinct payment operations. The lines match. Both jobs produced identical results from the same parsed quotes, so **Review question** asks why both runs were ordered. It sends nothing. **Valid split** shows why rejecting every repeated transaction hash would also be wrong.
7. **Receipt → Check invoice CSV.** The buyer proof is preselected. Choose [v2-original.csv](examples/v2-original.csv) and **Match locally**. Repeat from Receipt with [v2-corrected.csv](examples/v2-corrected.csv). Both total 0.30. Only the second matches. These CSVs project the signed lines onto the eventual close; the original was not paid. CSV row numbers include a header, statement rows do not.
8. **Receipt → Review two periods.** Viewing the synthetic first bill does not record it. Select **Record 3 fees** and confirm locally, then **Open next bill**. A differently ordered, independently matching second bill repeats the same three operations from the earlier record. The signed value is **0.30 XLM counted once**. Export an internal review note and register snapshot; keep the proofs/CSVs and replay the collision with the [CLI](docs/batch.md#local-cross-period-register). Reversal preserves its history and is not a refund. The register is only for this workspace on this computer—not chain state, identity verification, synced or tamper-proof storage.

Want a different input? **New review → Load sample → 1 stroop short** stops before ranking. **Invoices → Try a payment hold** is the older one-shot comparison: both revisions arrive together. The archive also predates the two-turn exercise. No external vendor was contacted.

![Receipt comparing the held and corrected charges with the actual Testnet close](evidence/receipt-1440.png)

[Mobile receipt](evidence/receipt-390.png) · [Repeated work](evidence/work-1440.png) · [Batch review](docs/batch.md) · [Signed hold](evidence/hold-1440.png) · [Single invoice](evidence/invoice-1440.png) · [Quote review](evidence/workspace-1440.png) · [Judge checklist](docs/acceptance.md) · [MCP](docs/mcp.md) · [Provider format](docs/provider.md)

## Verify independently

Run separately from the root. `verify` is offline unless you append `--online`. The last line deliberately returns **exit 2**.

```sh
node scripts/orbit.mjs verify evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json
node scripts/orbit.mjs audit evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/v2-corrected.csv
node scripts/orbit.mjs verify evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json --online
node scripts/orbit.mjs audit evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/v2-original.csv
```

`audit` exit codes: `0` item match; `2` comparison completed with discrepancies; `1` invalid proof, incompatible inputs or requested verification unavailable. Add `--online` as the final argument to check inclusion. The result distinguishes `matches` (line agreement) from `online` (fresh settlement verification). Neither is a payment instruction.

## What Stellar enforces

- **Off-chain:** `src/quotes.mjs` validates, deduplicates and ranks equal-quantity quotes using integer cents. Each allowed step has an output hash. The report includes the order ID, input, budget, calls and outputs; recalculation must reproduce its SHA-256 fingerprint. The app, not Stellar, decides which work fits the cap.
- **Funding:** `src/pair.mjs` builds the close transaction first. The buyer sponsors the task account's reserves and funds its cap. The open transaction sets a `preAuthTx` signer for precisely the close hash and disables the task master key. Both memos carry the v1 report fingerprint or, for v2, the approval fingerprint that also commits the signed statement and any previous bill. The v2 recipient must be the signer. No general spending key is delegated to a model.
- **Settlement:** One native XLM payment operation per completed tool, then the unused cap goes back to the buyer if nonzero. The temporary account is merged into the buyer. These operations are in one close transaction, not three independent transactions. The opening and closing transactions are **not** an atomic pair.
- **Verification:** `src/stellar.mjs` checks Horizon's network, hashes, envelopes, operation results, charged fees, merge and present balances against the saved pre-payment baseline. `src/invoice.mjs` maps verified operations to the signed report order; Stellar does not store human tool labels. An envelope alone proves neither inclusion nor service quality. The verifier relies on Horizon and the local baseline, not a historical account-state proof. A network reset, expired history or unrelated account activity can prevent live re-verification.

## Bring your own data

**Batch → Open batch:** [Multi-proof import, exclusion, line CSV and replay](docs/batch.md). This compares signed inputs in the current batch and against your separate, explicitly confirmed workspace-local register. A cross-plan work advisory is not a fraud finding.

**Invoices → Open files:** select a trusted *OrbitPact v1 or v2 proof with a signed transaction pair* (up to 580 KB) and an invoice. The proof includes source quotes. Prefer your own approval record rather than a proof supplied only by the biller. The **Expected CSV** button creates a template, not independent billing evidence. This does not parse general invoice PDFs, arbitrary Stellar transfers or monthly multi-task statements.

- Accept either exact header `settlement_tx,provider,tool,amount_xlm` or a plain 4–32-column CSV you manually map in the browser; the supported finance example has `invoice_id,amount,merchant,service,transaction,currency` and is in [examples/finance-export.csv](examples/finance-export.csv). Mapping requires a visible preview and explicit XLM-unit confirmation; no conversion or formula. Quoted fields, PDF parsing, mixed currency, 1–80 positive charges over 16 KiB or a different payee/settlement are unsupported or rejected.
- This tariff allows each tool at most once. Prefer an exact charge, otherwise assign the largest candidate to the matching operation. Other rows for that tool are duplicates. Missing, unexpected, blocked and incorrectly priced lines fail. Refunds and fees never count as tool revenue. Disputed amounts are reported separately, not netted. The audit hashes the original invoice text; different line endings change that digest.
- Uploaded invoice files are not saved in order History. An explicit local register entry contains only close-hash/operation references, time, head and review ID. Keep buyer proofs, original/projected CSV and snapshot separately for replay. Export and internal notes can contain linkable billing references; review them before sharing.

**Review → Import quotes:** UTF-8 CSV up to 32 KiB, one item, equal quantities, one independent quote per supplier, 2–200 rows. Quoted commas supported; no multiline cells. This is an illustrative landed-cost comparison, not purchasing advice or a purchase order. Tax, delivery performance, warranty and quality are not considered.

```csv
vendor,line,units,unit_usd,freight_usd
Aster,Q-101,100,10.20,60
Juniper,Q-202,100,10.00,35
Juniper,Q-202,100,10.00,35
Marlin,Q-303,100,9.75,105
```

Juniper's duplicate is kept once. Marlin's lower unit price loses after freight: $1,080 delivered vs Juniper's $1,035. Conflicting IDs or unequal quantities stop a review when duplicate resolution runs. Cap range: 0.05–10 XLM. Steps cost 0.05 (format), 0.10 (deduplicate), 0.15 (rank), 0.25 (25% freight stress). The first unaffordable step does not run. If the cap funds only validation, there is no cross-quote comparison or ranking.

## Optional Testnet write — not part of the read-only walkthrough

**Skip this section when judging.** `npm start` rejects `/api/settle` with HTTP 403. For ordinary local reviews only, an operator explicitly starting `node server.mjs --allow-testnet` enables the browser payment action. The guided Receipt exercise is always excluded. A separate **Review settlement → Approve & settle** then submits a new synthetic payment. The CLI command `npm run testnet` is also a write, independent of the web server. The settlement API is local and trusts the operator. The CLI is restricted to the public quote example. Never use Mainnet keys or real funds. Friendbot funds two ephemeral in-memory identities, one for the buyer and one for a demo tool recipient. The disposable provider signs its bill before approval; the buyer and task keys are created during preparation. No private keys are saved. This demo discards the provider key, so the recipient cannot spend the test proceeds. This classic settlement path is separate from the optional MPP example. It is not a third-party seller, custody product, escrow or Soroban contract.

`npm run testnet` starts a **new** order and prints the ID. To resume an interrupted CLI run, use `npm run testnet -- <order-id>` in the same checkout; for a browser run inspect **History**. First check both existing hashes; never resubmit a successful transaction. Never create a second order to retry. One local process per workspace: do not run a separate settlement process on the same order. Signed envelopes are saved before submission in `.local/orders/`. They can still be submitted while valid, so keep pending files private and do not delete them. Restart reuses the same hashes; it cannot repair a permanently failed close, which could leave the task funded. No Mainnet recovery guarantee. After successful CLI verification a synthetic bundle is written to `evidence/`; the browser exports via **Export proof**. The parties, amounts, approval fingerprint and transactions are public. No original quote text is put on-chain.

### Optional Windows proxy

If your network requires an existing local HTTP proxy, use a dedicated PowerShell session and Node 24.5+ for these commands. No system settings or TLS changes required. Close that session afterward.

```powershell
$u=[uri]'https://horizon-testnet.stellar.org/'
$p=[System.Net.Http.HttpClient]::DefaultProxy.GetProxy($u)
if ($p.IsLoopback -and !$p.UserInfo -and $p.Scheme -eq 'http') {
  $env:HTTPS_PROXY=$p.AbsoluteUri; $env:HTTP_PROXY=$p.AbsoluteUri
  $env:NO_PROXY='127.0.0.1,localhost'
}
node --use-env-proxy scripts/judge.mjs --online
node --use-env-proxy server.mjs
```

## Evidence boundary

This repository is a competition prototype. It currently has **no real user trial, no customer, no revenue, and no production deployment**. Supplier quotes, invoices, billing errors, and local review sessions are synthetic. The archived Stellar Testnet transactions were created for this demo and do not represent a customer payment or commercial use. OrbitPact makes no adoption, savings, or Mainnet readiness claim.

## Who can use this today?

Start with a team that pays for deterministic API calls, possibly ordered by an agent. The first integration is **a file check before approval**, not a new wallet or ERP migration. Keep the buyer request, independently pin the tool’s Stellar public key and ask the provider for signed, event-level charges. If it disagrees, return just the disputed rows and later verify a [reply](docs/provider.md#check-a-later-reply). An agent can inspect a pinned proof via [MCP](docs/mcp.md) but cannot accept or send money.

For finance, [periodic duplicate-invoice review](https://docs.oracle.com/en/cloud/saas/financials/25d/ocuar/payables-invoice-audit-listing.html) is an existing task. OrbitPact adds evidence **inside a payout**. On [28 deliberately constructed pairs](docs/batch.md#controlled-comparison-where-simple-rules-fail), checking for an excess total missed 7 overlaps; blocking every repeated close incorrectly flagged 6 disjoint pairs. The operation comparison isolated all 22 overlaps on that set. This is neither a comparison against an ERP nor a field accuracy estimate.

A second reviewer can [reproduce an exclusion](docs/batch.md#cli-and-handoff) without trusting the first calculation. If a spreadsheet already has trustworthy operation keys, it can do the same join. OrbitPact builds and verifies those keys from the buyer record. It cannot verify arbitrary AI output, infer purchase intent, authenticate a business or replace an ERP. No customer trials, measured savings or Mainnet readiness are claimed.

## Developer checks

| Command | Scope |
|---|---|
| `npm test` | Offline unit, local HTTP, real stdio subprocess, signed-pair reconstruction and simulated ledger failure/retry. Fixtures are not Testnet proof. |
| `node scripts/compare.mjs` | All 28 synthetic pairs, baseline decisions and known overlaps. |
| `npm run mcp:qa` | Exercise four default MCP tools without an LLM. A launch-time pinned register + invoice or payment + invoice adds one fixed-input tool; the payment review is Testnet read-only. See [MCP modes](docs/mcp.md). Optional MCP Inspector requires its own supported Node version. |
| `npm run mcp:qa -- --online` | Also read the public Testnet evidence. For a required local proxy, `node --use-env-proxy scripts/mcp-qa.mjs --online`. |
| `npm run mcp:qa -- --payment-review` | Recheck the fixed synthetic invoice and existing Testnet transaction through a launch-pinned MCP tool. No payment is sent. For a local proxy, `node --use-env-proxy scripts/mcp-qa.mjs --payment-review`. |
| `python -B scripts/browser_qa.py --offline` | Optional: existing Python Playwright, Edge (`EDGE_PATH` if needed) and Node 24.5+. Creates an isolated local profile. Screenshots go under `.local/` unless `--refresh-screens` is supplied. |
| `python -B scripts/browser_qa.py` | Same UI tests plus read-only online checks. No settlement request permitted by the test. |

## Verify a paid audit without paying again

A scripted MPP client paid **0.01 Test XLM** to a local audit service on December 23, 2026. That is the price of checking a fixed synthetic case, **not** another payment on the 0.30 XLM invoice. The service returned a summary signed by the receiving account. The two invoices claim validation and deduplication twice but miss ranking: 0.15 excess and 0.15 short. The evidence checks out; the bill still needs review.

| After the root install | What it checks |
|---|---|
| [Batch → Same total](http://127.0.0.1:4173/workspace#paid-audit) → **Verify offline** or `npm run proof:mpp` | Payer signature, XLM transfer and event, Stellar operation result, receipt references, payee signature and a fresh computation from the two bundled invoices. No live ledger lookup. |
| `npm run proof:mpp -- --horizon` | Also compares the exact envelope and execution result to a fresh Horizon read. |
| `npm run proof:mpp -- --online` | Also compares the envelope, execution result and raw contract event to a fresh Soroban RPC read. |

[Fee transaction on Testnet](https://horizon-testnet.stellar.org/transactions/1e6c19bbf0579c60d28fb2b13252d5eb7d6e90fb4975ea49efe02dfd2c7029f2) · [Saved evidence](mpp-agent/evidence/mpp-payment-proof.json) · [Desktop](evidence/paid-audit-1440.png) · [Mobile](evidence/paid-audit-390.png) · [Optional adapter and signing format](mpp-agent/README.md)

These checks need no MPP install, wallet, new payment or API key. Online modes fail if the chosen source is unavailable or disagrees; neither falls back to a cached success. On Testnet, historical records can expire. The payee signed the request ID and result digest, **not** the payment hash, fee or raw invoices. The receipt is unsigned; the audit is not on-chain. The local replay pins one case, not arbitrary customer input. Payment Inspector still handles classic payments only.

## Testnet reference

Two synthetic jobs settled on December 20, 2026 UTC. These jobs use classic Stellar transactions; OrbitPact deploys no custom contract. The separate MPP charge above calls the existing native XLM Stellar Asset Contract. Click any hash to read it directly. Each row below is a separate transaction, not a second purchase of the underlying goods.

| Job | Stage | Ledger | Transaction hash on Horizon |
|---|---|---:|---|
| v2 · corrected usage | open | 6346585 | [`1276e17a9f662e599a7324d7e712c69603da9a2d607dae0693c35716f1d8d485`](https://horizon-testnet.stellar.org/transactions/1276e17a9f662e599a7324d7e712c69603da9a2d607dae0693c35716f1d8d485) |
| v2 · corrected usage | close | 6346586 | [`4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6`](https://horizon-testnet.stellar.org/transactions/4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6) |
| v1 · report only | open | 6343156 | [`772adb03d9b7a11e1cf115d02f4662b6b6ba04380d2b2a1f39603237aad50850`](https://horizon-testnet.stellar.org/transactions/772adb03d9b7a11e1cf115d02f4662b6b6ba04380d2b2a1f39603237aad50850) |
| v1 · report only | close | 6343157 | [`b718dccddd7812dbcde4263f252fd835b85dd3e95e2d0e3135d92cf34d883674`](https://horizon-testnet.stellar.org/transactions/b718dccddd7812dbcde4263f252fd835b85dd3e95e2d0e3135d92cf34d883674) |

### v2: the corrected bill

[Buyer proof and both provider statements](evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json) · [Saved transaction results](evidence/v2-results.json) · [Saved operations](evidence/v2-operations.json) · [Live close operations](https://horizon-testnet.stellar.org/transactions/4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6/operations?order=asc&limit=10)

- Held fingerprint: `4c420f056d4b58cb7eb4bea912e8cd4bbcf69b1e3e127bc8705ecd119ec95b65`
- Approved fingerprint in both memos: `48b55ca725489610c2044c5b525ae948775c3b4993cea8123476f5be5f256dd3`
- Statement signer and payment recipient: `GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325`
- Funding authorized the exact close hash above. Local verification reconstructs the original hold; Stellar records the **accepted** fingerprint, not the off-chain refusal or an invoice document.

| Step | Held (test XLM) | Accepted | Horizon ID |
|---|---:|---:|---|
| Validate | 0.05 + 0.05 | 0.05 | [27258379311255553](https://horizon-testnet.stellar.org/operations/27258379311255553) |
| Deduplicate | 0.10 | 0.10 | [27258379311255554](https://horizon-testnet.stellar.org/operations/27258379311255554) |
| Rank | 0.10 | 0.15 | [27258379311255555](https://horizon-testnet.stellar.org/operations/27258379311255555) |
| Refund | — | 0.10 | [27258379311255556](https://horizon-testnet.stellar.org/operations/27258379311255556) |
| Merge | — | 0 extra | [27258379311255557](https://horizon-testnet.stellar.org/operations/27258379311255557) |

### v1: the earlier report

[Buyer proof](evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json) · [Saved transaction results](evidence/horizon-results.json) · [Saved operations](evidence/horizon-operations.json) · [Live close operations](https://horizon-testnet.stellar.org/transactions/b718dccddd7812dbcde4263f252fd835b85dd3e95e2d0e3135d92cf34d883674/operations?order=asc&limit=10)

The v1 pair binds report `4282368311a00f8e41b695c7364512ef1ccc7055b2ce7a8bd254f90f663b54f7`, not a signed usage correction. Its operations run from `27243651868426241` through `27243651868426245`. The v1 and v2 runs use different test accounts and order IDs. Both intentionally use the same example quotes. This makes the **Two payouts** comparison reproducible; it is not a claim about a real customer's purchases.

### Money and evidence limits

For **each** job: 0.40 cap, 0.30 to the tool, 0.10 back to the buyer, 0.00005 per transaction in separate fees. After Friendbot funding, each provider balance went from 10000 to 10000.30, each buyer from 10000 to 9999.6999, buyer sponsorship count from 0 back to 0 and merge remainder to 0. Unused faucet tokens have no Mainnet value and are not a purchase refund. Horizon IDs are indexes, not signed fields. Testnet records can expire. Archived responses let you check consistency, not current ledger inclusion.

## 2:30 product walkthrough

[Watch OrbitPact 0.11.0](evidence/OrbitPact-0.11.0-demo.mp4) · [English captions](evidence/OrbitPact-0.11.0-demo.en.srt) · [中文字幕](evidence/OrbitPact-0.11.0-demo.zh-CN.srt) · [Cover image](evidence/OrbitPact-0.11.0-demo-cover.png) · [Square logo](evidence/orbitpact-logo-1024.png).

This is a silent, edited product walkthrough assembled from current-browser QA captures; it is not a continuous screen recording or a user trial. It introduces invoice intake, source-field mapping, operation-level tracing, human follow-up and the local case center. Its final Testnet screen is explicitly an **offline replay of archived evidence**, not a fresh chain read. All business examples are synthetic.

## AI-assisted development

OpenAI Codex helped design and implement the application, write and run tests, prepare synthetic billing examples, and produce the documentation and captioned demo. The walkthrough combines captured browser states with explanatory overlays and excerpts from read-only checks. It is silent and edited for time, not a continuous recording or a user trial.

The app does not call a language model. Its billing checks use deterministic calculations, signatures and Stellar records. The optional MCP tools expose read-only checks; the paid MPP example uses a script, not an autonomous model. The local actors and invoices are synthetic. Testnet transactions are not customer activity.

## License

MIT. The Stellar SDK dependency is Apache-2.0. Third-party packages and licenses are listed in `package-lock.json`.
