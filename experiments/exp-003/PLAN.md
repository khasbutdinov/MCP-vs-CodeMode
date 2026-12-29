# EXP-003 · Pilot protocol

## Question

At what tested catalog size does on-demand tool discovery reduce token use and elapsed time while preserving the number of correct answers?

EXP-001 changed how an agent found tools and processed data. EXP-002 changed who did the work. This study keeps one direct agent and varies which tool schemas the model sees.

## Paired design

Each of the four [EXP-001 questions](../exp-001/src/lib/scenarios/catalog.ts) runs once per arm at each of six catalog sizes. That gives 24 pairs and 48 attempts. The [schedule](src/study.ts) interleaves sizes and rotates tasks. Each arm goes first twice at each size and three times per question. The members of a pair run consecutively. Every attempt starts with fresh messages and an empty discovery history.

| Catalog | Contents |
| --- | --- |
| 12 | Shared subset with a valid route for every question |
| 16 | Adds issue, commit, channel history and customer lookups |
| 24 | Adds eight other original tools, including alternative access paths |
| 32 | Complete EXP-001 catalog |
| 64 | Adds 32 read-only APIs for warehouses, workforce, outreach and procurement |
| 96 | Adds another 32 for travel, directory, learning and facilities |

The subsets nest. The same sorted catalog serves every question at a size. Added APIs have list and get handlers backed by deterministic fixtures. They do not supply evidence for the benchmark questions. Tool relevance, vocabulary and schema length vary with size. A threshold applies to this particular sequence.

| Fixed element | Setting |
| --- | --- |
| Data and reference | EXP-001 seed 20261225, clock, [task rules](../exp-001/src/lib/scenarios/guidance.ts), handlers and [structured checker](../exp-001/src/lib/engines/compare.ts) |
| Questions | Q4 churn and refunds, PR and stale issue triage, incident correlation, enterprise account scoring |
| Model | `gpt-5.4-mini-2026-03-17`, temperature 0, reasoning effort none, JSON answer, no response storage requested |
| Agent | One direct tool caller per attempt, same instructions and complete tool results in both arms |
| MCP | In-memory SDK transport, shared warm catalog per pair, JSON Schema validation |
| Limits per arm | 20 model turns, 64 actions including searches, 4 concurrent actions, 180 seconds, one attempt |
| Token guards | 100,000 cumulative input, 16,000 cumulative output, 4,800 maximum output per turn |

### What changes

**Static** sends every data tool schema on every turn that allows actions.

**Dynamic** sends only `discover_tools` at first. The model can issue one or more keyword searches on any action turn. The client scores each distinct normalized query term with four points for a tool name hit, one point for a description-only hit and zero otherwise. It drops zero scores, resolves ties by name and returns up to six names per query. Full schemas appear on the next turn and remain available. The runner rejects same-turn guesses and calls outside the visible set. Search has no access to task IDs, solution paths, reference answers or EXP-001 discovery hints.

Both arms use the same [request adapter](../exp-002/src/live.ts). A forced final turn omits tools. Setup, MCP handshake, catalog enumeration and indexing occur before timing. The comparison concerns schemas sent to the model. Both clients can enumerate the underlying catalog.

## Decision rule

1. **Accuracy.** Count full structured matches out of four at each size. A failed attempt is a miss. The original checker normalizes arrays and excludes the prose summary. It does not independently validate ranking order or every Slack citation. Preserve top-level mismatch names when possible.
2. **Tokens.** Sum provider-reported input and output tokens over all attempts and turns at that size. Include cached input, searches, repeated schemas and histories. Record input, output and cache counts separately. Token savings and dollar savings can differ.
3. **Time.** Compare median wall time per attempt at that size, including all provider requests, searches, tool calls and intermediate processing. Exclude scoring and file writes. Keep failed attempts and their costs visible.

A size qualifies when Dynamic matches at least as many answers as Static and has a strictly lower value for the selected metric. Report the smallest tested size that qualifies and continues to qualify at every larger tested size. Report three values for tokens, time and both together. An empty qualifying set means no observed crossover. A result at 12 is left-censored. A result at 96 has no larger confirmation. Do not interpolate between sizes or infer general significance from four questions.

The full ordered grid and complete usage are required. Inspect individual pairs for failures, changes in which questions pass, and the effect of cached input. The pilot is descriptive. Additional repetitions and catalogs with closer substitutes would be needed for a production rule.

## Cost and failure handling

Set an explicit budget before the first paid request. The [shared cost guard](../exp-002/src/contract.ts) models $0.75 per million input tokens and $4.50 per million output tokens, charging cached inputs at the full rate for budgeting. These are the runner's assumptions. With these limits it reserves $0.147 per attempt and requires $0.294 of headroom before starting a pair. Input estimates include a margin. Provider usage replaces the estimate after each request. Verify rates before spending.

Account for reported usage before parsing the answer. Save each attempt, including provider and protocol errors. Stop on unknown usage, a detected allowance overrun or insufficient headroom for the next pair. Never retry automatically. Missing answers and malformed answers stay in the record. Keep the free control separate from provider measurements.
