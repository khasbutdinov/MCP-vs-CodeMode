# EXP-003 V2 · Protocol before the rerun

This is a new paid batch with a separate capture directory. [Pilot 1](../pilot/README.md), its scores and the original [offline audit](../audit/README.md) remain frozen. Keep the four verbatim questions, six catalog sizes, 24-pair schedule, arm order, top-six lexical discovery, direct agent, model snapshot, limits and crossover rule from the [original plan](../PLAN.md). One attempt per arm and question at each size. Spend at most $2 for this batch, including incomplete attempts. Reserve $0.294 before starting each pair and charge all input at full rates for the guard. Save failures and stop on unknown usage. No retries.

## Changes shared by both arms

- Return corrected 2026 Slack parent and reply timestamps. Place customer conversations after the refunds and the incident conversation after the spike. Keep the message text and subsecond IDs. Search, history and thread lookup agree on the revised identifiers.
- Remove the precomputed usage decline from Stripe. Keep the same three delinquent customers but separate their evidence into customer status only, invoice only and subscription only. The union, all 48 scores, Q4 totals and top ten must remain unchanged in [independent SQL](../audit/ledger.sql).
- Require one row for every refunded customer, plain numeric USD amounts and exact Slack thread references for at-risk customers. Require descending score, then descending MRR including at the cutoff. Do not expose reference totals, answers or routes to the model.
- Keep both the original structured match and the corrected final match on each new response. The corrected match drives the primary crossover rule. Different prompts and evidence make the two batches descriptive comparisons only.

## Four measures per attempt

Report arithmetic means of attempt-level scores with equal weight. An error without an answer earns zero on calculations and final accuracy. Retain credit for actions already taken.

1. **Tool selection.** F1 over required capabilities attempted. A list and its point lookup cover the same capability. Count a required capability once even when the call fails. Each distinct unrelated tool is a false positive. Ignore discovery and specified supporting lookups. The exact mappings are in [evidence.ts](../src/v2/evidence.ts).
2. **Data completeness.** For each required capability, count distinct target record IDs actually returned by successful calls divided by the required IDs. Average the fractions across capabilities. Empty, repeated or failed lookups add no coverage. This measures retrieval of a defined evidence set. It cannot establish whether the model used the records.
3. **Calculation correctness.** Fraction of predeclared derived values matching their references. Missing or invalid values fail their individual checks. For non-arithmetic questions the checks measure the corresponding joins and deductions. We can check outputs only.
4. **Final answer.** Binary structured match. Require the original scored fields with the specified types, exact Slack evidence for refunds, and a correctly ordered top ten for health. Free-text summaries remain outside scoring. Preserve the original flag as `evaluation.legacy`.

| Question | Evidence groups and target counts | Calculation checks |
| --- | --- | --- |
| Refund audit | Q4 refunds 7, customers 7, open high-priority issues 4, Slack parents 4 | ARR, risk flag and open high-priority count for each of seven customers, plus both counts and total ARR (24) |
| PR triage | Open PRs 7, failing checks 3, linked stale issues 3 | Flagged count and three correct PR–issue joins (4) |
| Incident | Spike 1, production deployment 1, corroborating message 1 | Fingerprint, deployment ID, commit SHA and Slack flag (4) |
| Account health | Customers 48, past-due invoices 1, past-due subscriptions 1, open account tickets 28, metric windows 96 | Customer count and each of ten distinct names' scores, independently of membership and position (11) |

Reversing a correct ranking or omitting Slack citations can leave the calculation score at 100% while failing the final check. A correct answer can have incomplete recorded evidence. Report all four scores separately. There is no composite score.

## Recording and checks

Save the assistant text, tool calls, parsed answer, action arguments, retrieved IDs, errors and usage in a new study file. Preserve malformed or truncated text when the API returns it. No credentials, HTTP headers or tool result bodies are saved. Inspect the artifacts for sensitive content before committing. The scripted control must pass all four measures on all 48 attempts before paid capture. Run the injected HTTP, invalid-answer and SQL checks first. Use a clean source revision for capture.
