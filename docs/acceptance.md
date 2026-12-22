# Judge checklist

See [event details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) and [official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules). This checklist covers local behavior and independent verification. It is not evidence of entry or eligibility.

Use `npm run demo` as described in [How to run](../README.md#how-to-run). Run `npm run judge` separately for the offline script. No credentials or new transaction needed.

| Question | Action | Expected result |
|---|---|---|
| Will a new signed bill actually be held? | Receipt → Try a payment hold → Export proof. | One signed statement, no payment plan. Row 3 is underpriced, row 4 is a duplicate. Both totals 0.30. |
| Does the supplier reply after the dispute? | Download dispute JSON → Request correction → Verify locally before accepting. | A second statement arrives from the same local worker, but the first remains active. The dispute omits quotes; no provider contact outside the machine. |
| Does the proposal unlock payment? | Accept signed correction → Export proof → See archived payment. | Both revisions, `active:1`, no plan or payment. The archive is a different order. Try [a detached reply](provider.md#check-a-later-reply) to avoid even creating a local order. |
| Which version was paid? | Receipt → #3 → Inspect hashes and return → Check on Stellar. | Original and replacement total 0.30. Approval `48b55c…` binds the corrected three lines. Ledgers 6346585/6346586; ranking ID 27258379311255555. A failed read removes the live label. |
| Can I compare the files myself? | Receipt → Check invoice CSV → `examples/v2-original.csv` → Match locally; repeat with `examples/v2-corrected.csv`. | Same preselected v2 proof; only the corrected lines match. These files are unsigned projections, not two invoices issued by a real vendor. |
| Does 0.60 always mean duplicate billing? | Receipt → Compare bills → V2 duplicate, then Two payouts → Review question. | Three shared operations vs six distinct ones. In the second case the parsed quotes and all three output hashes recur. Ask why. The draft excludes quotes and is not sent. |
| Can I accidentally settle? | Start normally. Check `GET /api/mode` and inspect Review settlement on a new corrected order. | `settlement:false`, no approval button. The server rejects settlement requests. No payment needed anywhere on this checklist. |
| Did two bills cite the same payout? | Batch → Reissued bill → Trace on Stellar. | Each file matches alone. Six rows cite three provider payments. Trace resolves the real IDs, not a second transfer. Failed refresh removes IDs. |
| Can totals hide duplicate work? | Batch → Same total, Partial overlap and Valid split. | First: 0.15 over and 0.15 short. Second: only op 3 shared. Third: disjoint coverage, no overlap. |
| Can finance replay a review? | Reissued bill → Replay saved review → [review.json](../examples/review.json). Then Restore. | One file excluded, 0.30 active; restore shows 0.60. Changing billed amounts in the review fails. [File instructions](batch.md). |
| Why not compare totals? | `node scripts/compare.mjs` | Among 28 synthetic subset pairs, the above-total rule misses seven overlaps; the operation rule misses none on this specific set. |
| Is the signature enough? | Invoices → Same total → Try a payment hold. | Separate local provider, three completed events and four charges. Valid signature, both totals 0.30, 0.05 duplicate, 0.05 shortfall. No payment available. |
| Can I correct without charging twice? | Accept signed correction → Original bill → Review settlement. | Same execution, new fingerprint, old lines retained. The default server does not sign a buyer transaction or pay. |
| Does this work with separate files? | [Pin the provider](provider.md#try-a-detached-check), compare both versions, then change a key character. | First disputed, second matched, wrong key fails. Neither import creates an order. |
| Is the hold enforced outside the UI? | `npm test` runs direct API checks against an isolated workspace and a local-only network fixture. | A supplied match flag is ignored. Held charge, stale revision and wrong recipient cannot authorize payment. |
| What was billed twice? | Open Invoices → Overbilled. | Row 5 repeats a 0.10 XLM deduplication charge; row 6 bills a 0.25 blocked check. Signed total 0.30, not 0.65. |
| Can the totals agree and still be wrong? | Select Same total. | 0.30 on both sides, two findings. Undercharge and excess are separate. |
| Does a corrected CSV reconcile? | Compare Corrected, or import `examples/corrected.csv` with the [trusted proof](../evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json). | Exactly three matches. No double counting of refund or merge. No dispute note offered. |
| Where did the prices come from? | Select See signed review. Inspect the source, charges and report digest. | Juniper $1,035 delivered, $45 below next. Three completed tools. The 25% stress check has no payment operation. |
| What happens one stroop below budget? | New review → Load sample → 1 stroop short → Run review. | No ranking; 0.15 XLM of work fits. No transfer. Try 0.55 to include stress. |
| What if inputs cannot be compared? | New review → Load sample, edit the first quantity to 101 at a 0.40 cap. | No new comparison; quantity mismatch. |
| What was actually paid? | `npm run judge -- --online`. | Earlier v1 ledgers 6343156/6343157 and corrected v2 ledgers 6346585/6346586. Per job: 0.30 XLM to provider, 0.10 returned, total ledger fees 0.00010, no leftover sponsored reserve. If unavailable, no fresh confirmation. |
| Can someone change the report? | Export the signed proof. Edit `analysis.report.due` to `"0.65"`; import the copy through Verify. | Recalculation fails. Recomputing a replacement report still cannot keep the original signed transactions. |
| What can an agent see? | `npm run mcp:qa`; inspect [the tool boundary](mcp.md). | Four read-only tools; optional operator-pinned batch, file pair or usage proof, no arbitrary files or payouts. |
| What about a lost response? | `npm test` exercises interrupted submission, restart and repeated clicks against an in-process ledger fixture. | The same envelopes are reused. This is a local fault test, not another Testnet transaction. |

The invoices, provider, supplier quotes and pricing are synthetic, not evidence of customer demand, savings, service performance or external billing integrations. The two [funding and settlement pairs](../README.md#testnet-reference) are the on-chain evidence. The original rejection and the reviewer’s decision are local. The unused Friendbot funding is not the 0.10 refund. A production system would need an authenticated buyer, provider integration, independent baselines, recovery and a durable multi-user order store.
