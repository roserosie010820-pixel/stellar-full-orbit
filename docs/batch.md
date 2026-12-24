# Reconcile tool fees across invoice files

**Question for accounts payable:** did any two files claim the same signed fee? The unit here is a complete tool step, not an arbitrary fraction of a transfer. V2 duplicate uses the [v2 correction](../evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json). Two payouts uses both that and the [v1 proof](../evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json). All other rows use v1 only. The CSVs are synthetic; their overlap does not imply anyone actually claimed or received money twice.

## Two-minute walkthrough

Start the [local app](../README.md#how-to-run) and open [Batch](http://127.0.0.1:4173/workspace#batch). No login or wallet.

| Click | CSVs in `examples/` | What you should see |
|---|---|---|
| V2 duplicate | [v2-corrected](../examples/v2-corrected.csv) + [v2-reissued](../examples/v2-reissued.csv) | One v2 proof. 0.60 claimed, 0.30 signed, three operations reused. |
| Two payouts | corrected + v2-corrected | Two proofs. Six payment operations, 0.60 matched. Identical outputs trigger a separate question. |
| Reissued bill | [corrected](../examples/corrected.csv) + [reissued](../examples/reissued.csv) | Two individually correct files with different row orders. 0.60 claimed against 0.30 signed. Three shared operations. |
| Same total | [checks](../examples/checks.csv) + [checks-again](../examples/checks-again.csv) | 0.30 on each side. Both files claim operations 1 and 2. Operation 3 is missing. 0.15 excess **and** 0.15 shortfall. |
| Partial overlap | corrected + [ranking](../examples/ranking.csv) | Only operation 3 is shared. 0.15 excess. |
| Valid split | checks + ranking | Neither CSV is a complete invoice alone. Combined, each operation is claimed once. No overlap or shortfall. |

1. In **Reissued bill**, compare row 4 of `corrected.csv` to row 2 of `reissued.csv`. They cite the same 0.15 XLM ranking payment. Select **Trace on Stellar** for a fresh read, then follow the operation ID. Only the selected close is traced. This does not sign or submit anything.
2. In the synthetic exercise, assume the issuer confirms that `reissued.csv` is a copy. Choose **Exclude** for that file. No winner is chosen automatically. The remaining invoice matches. **Export review JSON**, then **Restore**. Use **Replay saved review** with that JSON or [the checked-in browser export](../examples/review.json). The result should say **Review reproduced**. A changed input or calculation fails the replay. In a different session open the original input set first.
3. **Line CSV** is for investigation. There is one signed amount per operation, one billed amount per active claim, and a separate total for each excluded file. Never add the columns together. Import identifiers as text in spreadsheets. The JSON retains all original claim rows, the exclusion set and the recomputed comparison. Neither export includes local filenames, quotes, keys or transaction envelopes. They still contain linkable IDs, amounts and billing details. Share only with authorized reviewers.

[Local view](../evidence/batch-1440.png) · [Mobile](../evidence/batch-390.png) · [Recorded live lookup](../evidence/trace-1440.png) · [Mobile lookup](../evidence/trace-390.png)

### Paid check on the Same total sample

Open [Same total](http://127.0.0.1:4173/workspace#paid-audit) → **Verify offline**. The 0.01 Test XLM charge bought a separate audit, so it never changes invoice totals, exclusions, claims or approval. This button only appears on the original sample without exclusions. It recomputes the batch and checks the [archived MPP evidence](../mpp-agent/README.md) against it; it never sends a payment or reads an external service. [Desktop](../evidence/paid-audit-1440.png) · [Mobile](../evidence/paid-audit-390.png)

## When different payments cover identical work

[Desktop](../evidence/work-1440.png) · [Mobile](../evidence/work-390.png)

**Two payouts → Review question** prepares a local inquiry with the affected close hashes and steps. It never sends a message. Ask which requests explain both jobs before deciding what to do. The two sample buyers and providers are different test addresses, not necessarily different people or companies.

For all verified plans in the batch, the comparison groups the report version and the entire ordered list of completed tool IDs and output hashes. Validation covers the parsed quote rows, including their order. Line endings alone need not distinguish two runs. A different quote, a different set of completed steps or a reordered input can prevent a flag. A legitimate rerun can trigger one. No partial or fuzzy matching. No cross-period lookup.

`repeatedWork`, when present in review JSON or MCP output, names the settlements, step IDs and distinct account counts, not the quotes or their output hashes. This does not change `summary.matches`, overlap totals, the line-only CSV or the CLI exit code. The advisory survives invoice exclusion and is checked on replay. Recompute an older multi-proof review if it omitted a now-applicable flag. A match is never permission to pay.

## CLI and handoff

```sh
# Same 0.60, two outcomes. Run separately. Expected exit codes: 2, then 0 with repeatedWork.
node scripts/batch.mjs evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/v2-corrected.csv examples/v2-reissued.csv
node scripts/batch.mjs evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/corrected.csv examples/v2-corrected.csv
# A deliberate v1 conflict: exits 2, with full JSON on stdout.
node scripts/batch.mjs evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json examples/corrected.csv examples/reissued.csv
# Real split in the example, no overlap: exits 0.
node scripts/batch.mjs --csv evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json examples/checks.csv examples/ranking.csv
# Reproduce the browser export from the original files in reverse order: exits 0.
node scripts/batch.mjs --check examples/review.json evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json examples/reissued.csv examples/corrected.csv
```

Pass multiple proofs and invoices as individual arguments. `--exclude <full file ID>` is repeatable; copy IDs from `files[].id`, not a filename or row number. `--check` supplies the saved exclusions instead and requires the full recomputed report to match. Exit codes: **0** all active lines match, **2** discrepancies remain, **1** invalid or mismatched inputs. Successful replay of an unresolved review still exits 2. The [MCP option](mcp.md#pin-an-entire-batch) has no exclusion argument.

## What is compared

- Input: 1–12 **trusted buyer-owned** signed OrbitPact Testnet proofs (up to 580,000 bytes each), 1–32 [invoice CSVs](../README.md#bring-your-own-data), 400 charge rows total. One settlement per CSV. Local HTTP body up to 2,000,000 encoded bytes including any saved review; use the CLI for larger sets within per-file limits. Review JSON up to 500,000 bytes. The app does not store uploaded files in History. Reopening a sample or reloading discards unsaved decisions.
- The [verifier](../src/pair.mjs) rebuilds the work, both transaction bodies, signers and prices, then [maps](../src/invoice.mjs) each completed step to its signed payment. The key is **network + close transaction hash + one-based operation number**. Tool names are mapped from the signed report, not guessed from the price. Different closes can have equal amounts. The CSV cannot pick an arbitrary operation. Invalid or unsigned proofs, repeated proof hashes, mixed settlements and wrong recipients stop the batch; unsigned merchant CSVs are claims, not proof of identity.
- The [batch calculation](../src/batch.mjs) counts every proof once, even if its last invoice is excluded. Disjoint files may cover one settlement. Multiple references within a file are `duplicate`; across files they are `overlap`. All involved rows remain visible. For amount differences only, [the common rule](../src/match.mjs) takes one exact amount if present, otherwise the largest candidate. All other rows are excess. A 0.15 step billed as 0.12 and 0.04 is **not** a valid split of one step: excess 0.04, shortfall 0.03. No automatic netting or write-off.
- File IDs are SHA-256 of UTF-8 bytes plus an occurrence number for identical copies. Byte-identical copies are interchangeable, not independently authenticated submissions. `batchId` binds the sorted proof references and file multiset; `reviewId` additionally binds exclusions. Editing line endings changes a file ID, renaming does not. A review checks a reproducible calculation, **not** who approved it: anyone with the inputs can compute a different exclusion set. It is neither a signed accounting entry nor a payment authorization. Only the supplied batch is covered. There is no persistent or global duplicate registry.
- **Trace on Stellar** checks both transactions and current balances using the same assumptions as [single invoice verification](../README.md#what-stellar-enforces). It also reads the ordered close operations from Horizon, verifies count, success, transaction, source, destinations, amounts, native asset and merge, then links each row to its Horizon operation ID. These IDs are index data, not signed XDR fields. Changing the batch or a failed refresh removes the corresponding live status. Exported comparisons remain offline. [Archived v1](../evidence/horizon-operations.json) and [v2 operations](../evidence/v2-operations.json) omit `_links`; they do not prove current inclusion.

## Controlled comparison: where simple rules fail

`node scripts/compare.mjs` prints every case. `npm run judge` runs the same code. From one three-operation example, form the seven nonempty subsets of its exact charges, keeping their order. Pair the subsets without regard to order, including equal pairs: 28 cases. Bits 1, 2 and 4 in the output denote validation, deduplication and ranking. Ground truth is a nonempty set intersection computed before auditing. Twenty-two pairs overlap; six do not. **Only cross-file overlap is scored**: disjoint subsets can still have missing work.

| Rule used to flag a pair | Overlaps caught | Overlaps missed | False alarms | Correctly clear |
|---|---:|---:|---:|---:|
| Identical CSV bytes | 7 | 15 | 0 | 6 |
| Same close hash | 22 | 0 | 6 | 0 |
| Combined total exceeds signed amount | 15 | 7 | 0 | 6 |
| Shared signed operation | 22 | 0 | 0 | 6 |

This experiment measures operation overlap, not repeated-work advisories. These are deliberately small synthetic cases within one known tariff, not a real-world detection rate or a comparison with commercial products. A spreadsheet that already has reliable operation keys could implement the same join. OrbitPact supplies the verified mapping, event checks, review and replay. [Oracle's multi-field checks](https://docs.oracle.com/en/cloud/saas/financials/25d/fappp/how-can-i-find-duplicate-invoices-without-considering-the.html) and [invoice audit report](https://docs.oracle.com/en/cloud/saas/financials/25d/ocuar/payables-invoice-audit-listing.html) document the broader workflow, not demand for this product. This approach is a poor fit for teams without buyer proofs, itemized deterministic usage or operation-level billing.


## Local cross-period register

This is separate from a one-batch review and from browser **order History**. A human explicitly records complete, fully matched fee references. Viewing, exporting, importing, tracing or reading Horizon does not write. An invoice can claim matched *whole* steps now while leaving other signed steps unclaimed; partial amounts for one step do not combine. Disputed lines or exclusions must be resolved before recording.

**Two-period sample:** Receipt → **Review two periods** → `first` → **Record 3 fees → Confirm local record → Open next bill**. The reordered second sample is independently exact, but points at the same three paid operations. Three overlaps; `0.30 XLM` signed value counted once. The second record is refused. This is synthetic local input over old Testnet evidence, not an assertion that a real customer billed twice.

- Collision identity: Stellar Testnet + settlement close hash + 1-based paid operation. The match surfaces every current file/row/price and the prior review. It counts each *shared signed operation* once—never sums repeat invoices. This is not an amount lost, claimed or transferred.
- Confirmation re-runs proofs, CSVs and exclusions against the live register head; stale tabs fail. Restart replays the local sequence. Damaged data is an error, not an empty register.
- Reversal is an append-only reference to its record; it is not a refund. A JSON snapshot omits source CSVs, quotes, amounts, signer addresses, envelopes and account identities. Keep source files separately.
- Hash chaining detects inconsistent accidental changes. No key signs it: a person controlling local files can rewrite it. It is neither Stellar data nor a synced, shared or tamper-proof ledger. Copies can be indistinguishable. Do not feed merchant-facing decisions on this basis alone.

**Replay a collision.** Export both `review-*.json` and `claims-*.json`; keep the buyer-owned proof and CSV:

```sh
node scripts/register.mjs --check review.json claims.json evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/v2-reissued.csv
```

Exit `2`: valid inputs, registered conflict; `0`: no conflicts and exact whole claims; `1`: invalid file/proof/register. The read-only CLI never updates the register or queries Horizon.

### Optional read-only MCP view

A reviewer may select a snapshot + proof + invoice at process launch. That session exposes `check_pinned_claims({})` only. It returns current overlap references and signed-value subtotal; no register writes, runtime path selection, other history, live data or authority. Hosts can forward MCP output to an LLM. Pin only material permitted for that host. This single-process pin is a local inspection aid, not a standalone MCP client or background agent. See [launch details](mcp.md#pin-a-cross-period-register-check).
