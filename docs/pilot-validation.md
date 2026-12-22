# OrbitPact: one-session usability and market-validation protocol

**Status: prepared, not run.** This protocol is not a customer, pilot, or demand signal. The project owner must recruit a participant and obtain consent; do not use confidential billing data in the first session.

## Who to invite

Prefer a buyer-side person who actually reviews invoices or spend for metered API/tool services: accounts payable, procurement, FinOps, or operations. A tool/agent developer is a useful second perspective, not a substitute for buyer-side validation. Avoid relying only on someone with no relevant billing responsibility.

## Privacy and consent

- Explain that this is an early local prototype, not a production financial control or fraud detector. It uses synthetic Testnet examples and may make mistakes.
- Ask permission to observe and take anonymous task notes. No audio/video recording by default. Stop if consent is declined or withdrawn.
- Use built-in synthetic cases first. Do not request invoices, credentials, wallet access, account access, company/counterparty names, or personal data.
- If the participant independently chooses to try their own material later, keep it on their device, use a redacted export, and do not copy, upload, email, or retain it. The app may save local work files; close or remove them only with the participant's consent.
- Record broad role category, task outcome, confusion, and volunteered next intent. Never record names or employers.

## Twelve-minute session

### 0:00–1:00 · Frame the session

Say: “We are testing whether the workflow is understandable, not testing you. This is an unfinished local demo with synthetic examples. Please say what you expect and what is confusing. I will not explain buttons while you work.” Confirm consent and that no real transaction or external message will be sent.

### 1:00–4:00 · Find the billing problem

Give the participant the local app at Receipt and ask: “Would you approve this invoice based only on the total? Show me what you would check before approving it.” Do not point out the repeated or underpriced line.

Observe whether they independently locate the discrepancy, use the signature/usage evidence, and understand that matching totals do not prove correct line items. Note confusing labels or unsupported assumptions.

### 4:00–7:00 · Understand correction and authority

Ask them to request the synthetic correction, compare both versions, and explain what changed and whether any payment occurred. Then ask: “What would you need to see before trusting this correction in your own process?”

Do not suggest that a signature proves business authorization or service quality. Note if the UI gives that impression.

### 7:00–10:00 · Review repeated claims

Open **Batch → Reissued bill**. Ask: “Are these two files each correct? What do they have in common? What would you do next?” Let them decide whether to trace, ask for clarification, or exclude a file. Never lead them toward a fraud conclusion.

If time permits, open the cross-period register only after asking whether it is relevant to their work. Explain that the register is local to this machine, not a shared ledger.

### 10:00–12:00 · Ask for fit, not praise

1. “Which step, if any, would save time or reduce a real risk in your current process?”
2. “What evidence is missing before you could act on this?”
3. “Where would this fit: before AP approval, after payment, or nowhere?”
4. “What do you use today instead?”
5. “Would you choose to use this again on a real, redacted bill? What must change first?”

A polite “interesting” is not demand. Count continued-use intent only if they name a concrete next task and voluntarily offer to try again; label it willingness, not adoption.

## Anonymous observation sheet

| Field | Record |
|---|---|
| Participant category / relevant experience | Broad category only; no name or employer |
| Consent for notes | Yes / No; if no, do not record observations |
| Tasks attempted / completed without help | Receipt discrepancy; correction review; repeated-claim decision |
| Approximate time and confusion points | No identifying details |
| Evidence trusted or distrusted | Paraphrase without personal/business details |
| Current substitute / workflow | Broad description only |
| Concrete next task offered | Yes / No; task only, no company or invoice |
| Would use again / why not | Quote only if explicitly approved; otherwise paraphrase |
| What must change before real use | Security, integration, data, workflow, policy, or other |

## How to interpret the result

One session can expose usability failures, not prove market size or willingness to pay. Completing a synthetic task does not make the participant a customer. A verbal “yes” is not a pilot. Do not claim savings, adoption, or production readiness. If nobody is available, mark the session **not run**; automated tests are not substitute evidence.

Map any follow-up code change to a witnessed failure, then add a regression test for that exact behavior. Avoid adding x402/MPP, ZK, or other protocol labels without a demonstrated user need and a complete, testable integration.
