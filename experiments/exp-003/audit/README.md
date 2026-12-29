# Why did both arms miss the same two questions?

**We reproduced both reference answers from the raw fixtures with independent SQL. The archived checker accepted valid answers through both tool paths at all six catalog sizes.** We found gaps in the task contract, scoring and diagnostics. We found no evidence that a wrong reference total, truncated data on the tested routes or an incorrect tie break caused the zero scores.

[Independent calculation](ledger.sql) · [Offline checks](score.test.ts) · [Paid traces](../pilot/study.json) · [Mismatched fields](../pilot/runs.csv) · [All recorded pairs](../../../EXPERIMENTS.csv)

## The pattern predates EXP-003

Each fraction counts full reference matches per attempt on that question. Only the original questions are comparable. The medium and hard suites used different tasks.

| Study | Method | Refund audit | Account health |
| --- | --- | ---: | ---: |
| [EXP-001, ground-truth stage](../../exp-001/results.json) | Classic MCP | 0/2 | 0/2 |
| EXP-001, ground-truth stage | Code Mode | 0/2 | 2/2 |
| [EXP-002, original V3](../../exp-002/pilot/pairs.json) | Direct MCP | 0/1 | 0/1 |
| EXP-002, original V3 | A2A + MCP | 0/1 | 0/1 |
| [EXP-003, paid pilot](../pilot/README.md) | Static | 0/6 | 0/6 |
| EXP-003, paid pilot | Dynamic | 0/6 | 0/6 |

- The first two EXP-001 batches recorded agreement only. A disagreement does not identify the correct method. At the independently scored stage, Code Mode could execute calculations in JavaScript. Its two health answers passed the structured test. Rank order was not separately checked. Two pairs cannot isolate the effect of executing code.
- EXP-002 also recorded [V1](../../exp-002/pilot/v1.json) and [V2](../../exp-002/pilot/v2.json). Both methods missed both questions in those revisions. The team had a truncated health response in V1 and invalid evidence columns in V2. In V3 it reached the refund action limit after 59 MCP calls and five delegations, before returning an answer. That is an execution failure. Direct supplied the expected Slack citations but missed account data and the ARR total. Both V3 health responses differed on `ranked`.
- We checked the EXP-001 fixture, generator, scenario catalog, guidance, schema definitions, handlers, synthesis, references and comparator against `742ecd2`. The files were identical after the directory move. The shared library also matched at `2aa8542` and `4151371`. Agent instructions and execution procedures differed across studies. EXP-002 added separate citation and rank diagnostics.

## Refund audit

Seven distinct customers received refunds in Q4 2026. Four had open priority 1 or 2 issues carrying the customer's slug. The reference counts every refunded customer in `accounts`, with only the four at risk contributing to the total.

| Customer | Open P1 or P2 issue | MRR in USD | ARR at risk in USD |
| --- | --- | ---: | ---: |
| Northwind Logistics | LIN-441 | 4,200 | 50,400 |
| Helios Analytics | LIN-502 | 4,380 | 52,560 |
| Cobalt Freight | LIN-388 | 4,740 | 56,880 |
| Meridian Payments | LIN-519 | 4,920 | 59,040 |
| **Total** | **4** | **18,240** | **218,880** |

All 12 EXP-003 answers differed on `revenueAtRiskUsd`. In **five Static and two Dynamic attempts**, every other scored field matched, including each account's ARR and risk flag. Those seven failures are localized to the aggregate. The archive retains field names only. An incorrect sum, an omitted value and a formatted currency string can all produce that flag. For example, the checker accepts `218880` and `"218880"` but rejects `"$218,880"`. We cannot tell which value was returned.

The other five refund answers also differed in the account array. At 96 tools Dynamic never discovered or called `stripe.list_refunds`. At 12, 16 and 32 tools Dynamic encountered 20 thread lookup errors in total. The primary comparator ignores Slack evidence. A missing citation by itself therefore cannot explain a failed primary score.

## Account health

The SQL calculation scored all 48 customers from the two telemetry windows, invoice and subscription states, customer status, and open issues. It applied the billing bonus once per customer. It sorted by descending score and then descending MRR.

| Rank | Account | Score | MRR in USD |
| ---: | --- | ---: | ---: |
| 1 | Cobalt Freight | 83 | 4,740 |
| 2 | Ironleaf Security | 78 | 5,640 |
| 3 | Helios Analytics | 50 | 4,380 |
| 4 | Northwind Logistics | 50 | 4,200 |
| 5 | Glassharbor | 43 | 1,860 |
| 6 | Northstar Clinics | 43 | 1,820 |
| 7 | Pinnacle Robotics | 38 | 5,280 |
| 8 | Meridian Payments | 35 | 4,920 |
| 9 | Paperkite | 35 | 684 |
| 10 | Pebble Pine | 23 | 1,780 |

Five accounts scored 23. Pebble Pine won the last position on MRR. The next candidate was Nimbus Cartography at $1,460. A different last member fails. Reversing the ten correct rows passes the primary comparator. All 12 paid answers differed on the projected `ranked` array. That requires a discrepancy in the members, scores, length or representation beyond a mere permutation. The tie is a possible difficulty. We have no evidence that it was the actual mistake.

All six Static attempts and three Dynamic attempts matched `accountCount`. Dynamic also missed that field at 32, 64 and 96 tools. At 16 tools it made 48 individual customer lookups. At 64 tools all 18 single customer lookups returned errors. At 96 tools it called neither a Stripe customer endpoint nor the telemetry endpoint. The two architectures can receive the same failing grade through different paths.

## What the audit exposed

| Finding | Impact |
| --- | --- |
| The refund prompt asks which accounts remain at risk. The output contract does not explicitly state that `accounts` must include every refunded customer. | A response listing only the four at-risk customers with correct totals fails the seven-row check. This cannot explain the seven total-only misses. |
| The original comparator matches arrays without regard to order. | A reversed health ranking passes. This can overstate quality and cannot turn a correct ranking into a miss. |
| The original projection drops Slack citations. The four supporting thread IDs resolve, but their timestamps decode to December 14, 2024, while refunds are from 2026. | The fixture chronology is inconsistent. An answer without any Slack citations still passes when the scored refund fields match. |
| Stripe customers already include usage drop and status. For all 48 rows these match the telemetry-derived drop and combined past-due indicator. | The seed permits a shortcut. A correct health score does not establish use of all three systems. |
| Logs preserve mismatched field names and tool errors without answer values, argument values or tool error text. | Exact numerical mistakes and erroneous IDs cannot be reconstructed. The strict pass count masks near misses. |

For a future version, explicitly specify the seven-row scope as “one row for every distinct refunded customer”, require plain USD numbers, fix the Slack fixture dates and score citations and order separately. Keep the original pass flag for comparison. At scoring time, record whether the total is absent, unparsable or inconsistent with the returned account rows. Record missing, extra and wrongly scored top-ten members plus order as separate diagnostics. Freeze those changes before measuring again. This audit did not change any paid result.

## Reproduce offline

Run `npm ci` from `experiments/exp-003` if the dependencies are absent. Use a Node.js version that supports `node:sqlite` without a flag, such as Node.js 24 or 25.

```sh
npm run audit:scores
npm test
node pilot/check.mjs
```

The audit uses an in-memory SQLite database and a local substitute for the OpenAI HTTP transport. It exercises the production request adapter, MCP client and server, tool visibility, serialization, parsing and final scoring. Known valid requests retrieve the rows. We compare those rows to the fixture before sending them to SQL. The tested routes return 48 customers, 33 open issues and either seven Q4 refunds or 144 invoices, 48 subscriptions and 96 API request measurements. All 24 controls passed (two tasks × two methods × six sizes). No provider requests were made.

These controls demonstrate that a complete route exists. They do not replay the exact paid arguments, which were never stored. Separate negative tests reject an incorrect total, incomplete lists, a wrong score and a wrong member tied at the cutoff. The [paid pilot](../pilot/README.md) and its scoring rule remain frozen.
