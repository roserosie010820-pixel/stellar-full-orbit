# Read-only MCP integration

This local stdio server implements a small subset of [MCP 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/tools). It does not expose a network port, signing tool, file browser, wallet, settlement or shell. The included client tests the protocol using real subprocesses. No hosted model or third-party client compatibility certification is claimed.

## Reproduce

After following the [README](../README.md), run `npm run mcp:qa`. It starts the server, negotiates initialize → initialized, lists four default tools, calls each, checks text and structured output, then shuts down. `npm run mcp:qa -- --online` adds public Testnet reads. The opt-in `npm run mcp:qa -- --payment-review` checks the pinned invoice review below against the historical Testnet transaction. For a Windows proxy use `node --use-env-proxy scripts/mcp-qa.mjs --online` or append `--payment-review`. The server itself waits for newline-delimited JSON-RPC; do not put npm banners on stdout.

Example host entry (use the actual absolute path and the configuration keys required by your host):

```json
{
  "mcpServers": {
    "orbitpact": {
      "command": "node",
      "args": ["/absolute/path/to/orbitpact/scripts/demo-agent.mjs"]
    }
  }
}
```

| Tool | Input | Scope |
|---|---|---|
| `list_invoice_examples` | `{}` | Names of bundled examples |
| `audit_sample_invoice` | `{"scenario":"equal-total"}` | One of `overbill`, `equal-total`, `corrected`. Optional boolean `online`, default false. |
| `get_expected_sample_invoice` | `{}` | CSV from the public signed plan, not a real bill |
| `inspect_sample_settlement` | `{"online":true}` | Public sample proof. Online reads only the configured Horizon Testnet. Default offline. |

Try asking: *Check the equal-total sample. Which rows disagree, and does the result prove settlement?* Expect a price discrepancy on row 4 and duplicated validation on row 5. Excess and shortfall are both 0.05 XLM. `matches:false` is a completed audit, not a tool error. Offline `online:false` never proves inclusion.

## Verify the v2 records in a host

The default four tools use the earlier v1 settlement. For the corrected v2 proof or the two-proof comparison, choose **one** of these launch commands instead. Each starts an interactive stdio server, not a command that prints a report and exits. For an automated check, `npm run judge` exercises both with real stdio requests and then shuts down the processes.

```sh
node scripts/demo-agent.mjs --usage evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json
node scripts/demo-agent.mjs --batch evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/corrected.csv examples/v2-corrected.csv
```

- Call `inspect_pinned_usage` with `{}`: matched revision 2, original held, `signedPlan:true`. This is not a fresh ledger lookup.
- Call `audit_pinned_batch` with `{}`: `summary.matches:true`, zero shared operations and one `repeatedWork` group. The approval question is why both analyses occurred. Do not interpret a line match as clearance. No private files or lookup paths can be selected by a tool argument.

## Independent host check with MCP Inspector

The project's own client is exercised by `npm run mcp:qa`. For an independent host implementation, the pinned v2 usage proof was also checked through the [MCP Inspector](https://github.com/modelcontextprotocol/inspector) CLI v2.20.0. This optional check is not a project runtime dependency. It uses local stdio only; no Inspector web server, model, Horizon request, or payment is involved.

From the repository root, run with a Node version supported by Inspector v2.20.0 (tested with Node 24.24.0; the optional Inspector v2.20.0 CLI accepts `^22.23.4 || ^24.22.1 || >=26.12.1`, while the main project itself still requires only Node 22.12.0 or newer):

```sh
npm exec --yes --package=@modelcontextprotocol/inspector@2.20.0 -- mcp-inspector --cli --strict node scripts/demo-agent.mjs --usage evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json --method tools/list
npm exec --yes --package=@modelcontextprotocol/inspector@2.20.0 -- mcp-inspector --cli node scripts/demo-agent.mjs --usage evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json --method tools/call --tool-name inspect_pinned_usage
```

The first command lists all five pinned-mode tools and exits successfully with no schema portability errors. The second returns `matches: true`, `signedPlan: true`, `original.matches: false`, `online: false` and `authorization: false`. This confirms one independent MCP host can discover and call the tools; it is not a third-party certification or customer test.

## Pin one approved pair of files

A human can opt in to a fifth tool by starting the server with two fixed launch arguments. Example using public data:

```sh
node scripts/demo-agent.mjs --pin evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json examples/overbill.csv
```

In a host, append `"--pin", "/absolute/path/proof.json", "/absolute/path/invoice.csv"` to the `args` array. Files are read and verified once at startup. `audit_pinned_invoice` takes `{}` only. The caller cannot change inputs, select a file, request an online check for the pinned inputs, or retrieve the original quotes. Restart to select a new pair. Invalid inputs fail startup with no fallback sample.

The result still exposes tool identifiers, charges, findings, invoice hash and public account/transaction references. A host may forward results to its model provider. Only use materials authorized for that client. The server does not control any other tools installed in the host.

## Pin a signed usage review instead

Choose **Try a payment hold → Export proof** in your own workspace. Instead of `--pin`, use `node scripts/demo-agent.mjs --usage /absolute/path/buyer-review.json`. The optional fifth tool is then `inspect_pinned_usage`, taking `{}` only. It returns the signer, revision, line comparison and any original discrepancy, never the source quotes. `signedPlan` refers to a buyer transaction pair; a provider signature alone is not a buyer approval. `authorization:false` and `online:false` are deliberate. This tool cannot change a revision or pay.

Use a trusted buyer-owned proof, not a self-asserted provider identity. For independent vendor files use [the detached CLI or browser](provider.md#try-a-detached-check) with a previously known signer key. No private key is required. The four pinned launch modes are mutually exclusive.

## Pin an entire batch

```sh
node scripts/demo-agent.mjs --batch evidence/a93b5640-e787-4059-8e83-ac6d4d483d19.json examples/corrected.csv examples/reissued.csv
```

The fifth tool `audit_pinned_batch` accepts only `{}`. It returns the [offline batch comparison](batch.md), including the original file IDs and conflicting row references, but not the filenames, source quotes or signed transaction envelopes. A human selects all paths when starting the process. No tool argument can change them, exclude a file, change a decision, read live data for this batch or make a payment. Invalid inputs stop startup. `npm run judge` compares the structured MCP response with the local calculation for the same two CSVs.


## Pin one live payment review

Select the Testnet transaction hash and invoice CSV before the MCP host starts. The server validates every invoice row against that one hash at startup, then exposes `review_pinned_payment({})`. The tool has no runtime arguments: an agent cannot select another file, hash or recipient. It reads the chosen hash from Stellar Testnet and uses the Stellar SDK to compare Horizon payment fields with the transaction envelope. It cannot sign, approve or send funds.

The checked-in repeat case has two synthetic bills claiming the same three operations. It reports six row exceptions, three reused operations and 0.60 XLM claimed against 0.30 XLM paid. Its complete-coverage scope is pinned to the sample payee; the 0.10 XLM refund is not treated as a vendor invoice payment.

```sh
node scripts/demo-agent.mjs --payment-review 4bcff705d9514babf77fd50a08596a2d30befb3d1fb4560dc684bae3e293dbe6 examples/inspect-repeat.csv --recipient=GCNYNIQYB3Z36RRSDTRUBNX7PKOBXWIWMC4SLZHJ3IVQLGYHHEB7O325 --complete
npm run mcp:qa -- --payment-review
```

The first command starts the host-facing stdio server. For a fresh check of this fixed example, use the QA command; it verifies the live Testnet result and shuts down. The tool is read-only but contacts public Horizon (`openWorldHint:true`). Its result is marked `redacted:true` and contains only the transaction hash/ledger, counts, totals and exception summaries; it omits the full CSV projection, payment parties and raw envelope. `hostMayForward:true` is a reminder that an MCP host may still forward the returned summary to its model provider, so only use material the reviewer is authorized to share. A match does not verify the supplier, service delivery, purchase authorization or invoice authenticity.

## Pin a cross-period register check

For an **internal** review, select the exported snapshot first, then a trusted buyer-owned proof and the invoice:

```sh
node scripts/demo-agent.mjs --register claims.json evidence/15b679ad-09ad-4890-99c6-a74d506dddbb.json examples/v2-reissued.csv
```

This exclusive launch mode validates those inputs once and exposes `check_pinned_claims({})`. The tool cannot write/reverse the register, query Stellar, list other entries, or select runtime files. Output is limited to the register head, current review, remaining operations and conflicting operation/file-row-price references; each shared signed value is counted once per operation. It is not proof of second payment or abuse. Hosts may forward MCP output to an LLM; use only billing material the reviewer is allowed to share. The local snapshot is unsigned, so check it through your own process and keep proofs/CSVs for replay. `npm test` checks the snapshot is unchanged. Regular `npm run mcp:qa` still tests the four unpinned default tools.
