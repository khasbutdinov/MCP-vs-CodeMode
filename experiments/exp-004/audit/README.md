# EXP-004 · Why did Cache on make 20 more requests?

**The model grouped fewer tools into each response with caching enabled in this pilot.** It asked for 243 MCP calls in 81 batches. With caching disabled, it asked for 246 calls in 60 batches. Each batch consumed a model turn. One On attempt stopped before the final answer, leaving a difference of 20 requests.

**We also found a Slack date filter bug.** It hid evidence in nine calls across five pairs. The timing and cost differences persist when we remove both arms of all five pairs. The [original pilot](../pilot/README.md) and its scores remain frozen. All checks below ran offline.

[Annotated replay](replay.html) · [Pair ledger](pairs.csv) · [Recomputation](check.mjs) · [Replay tests](../tests/audit.test.ts) · [Original messages and usage](../pilot/study.json) · [Original protocol](../PLAN.md)

## Counting requests

| Across 24 attempts per arm | Cache off | Cache on |
| --- | ---: | ---: |
| Model replies requesting tools | 60 | 81 |
| Model replies returning an answer | 24 | 23 |
| **Total model requests** | **84** | **104** |
| MCP calls | 246 | 243 |
| MCP calls per tool batch | 4.10 | 3.00 |
| Batches containing just one call | 18 | 44 |
| Repeated calls with the same name and arguments within an attempt | 7 | 11 |

On made eight more requests for refunds, seven more for incidents and five more for account health. PR triage took 19 in each arm. In pair 22, the On agent used seven turns and 85,853 input tokens. The next estimated prompt would have exceeded the cumulative 100,000-token limit. That attempt counts as a miss.

**Pair 4 shows the mechanism.** The first seven calls matched in name, arguments and order. Off requested them in batches of four and three, then answered in turn three. On requested one, one and five. It then repeated four calls separately and answered in turn eight. It checked unpaid subscriptions again, fetched the same overdue invoices twice more and repeated the Linear issue query. The task took 3.51 s Off and 9.03 s On. Neither answer passed. This pair never used Slack.

## Where the time went

| Client measurement | Cache off | Cache on |
| --- | ---: | ---: |
| Mean time per model request | 1.397 s | 1.371 s |
| Sum of time inside model requests | 117.369 s | 142.613 s |
| Sum of task times | 117.802 s | 143.181 s |
| Median task time | 4.195 s | 5.283 s |

Of the 25.38 extra seconds across all tasks, 25.24 were inside model requests. Local work including preparation and MCP execution accounted for about 0.13 s of the difference. The [client timer](../../exp-003/src/run.ts) wraps a complete request and response, including network time. Parallel MCP call times can overlap. The pilot did not measure time to first token or server processing separately.

On finished faster in 8 of 24 pairs. The median of the 24 paired differences was **+345 ms**. Subtracting the two group medians answers a different question. The following groups were selected after the run.

| On requests compared with Off | Pairs | On faster | Median paired change |
| --- | ---: | ---: | ---: |
| More | 12 | 1 | +2.233 s |
| Same count | 6 | 2 | +0.135 s |
| Fewer | 6 | 5 | −1.085 s |

Only three pairs (7, 13 and 15) matched every tool name, argument, order and batch boundary. The final output lengths still differed. Across rounds 1–3, On made 59 requests and Off made 38. Across rounds 4–6, On made 45 and Off made 46. These are six repetitions of four tasks. The data provide little basis for predicting how caching affects turn count or individual request latency.

## Checking the harness

- The [adapter](../src/provider.ts) creates a fresh conversation per attempt. Both arms offered the same 32 tools and allowed parallel calls. All 24 opening request digests matched after removing cache policy. The provider reported zero reads and writes on all 84 Off requests and reads on 100 of 104 On requests.
- The model chose different first batches in 15 pairs, comparing ordered tool names and parsed arguments. All 489 distinct call IDs map to the expected actions. The runner dispatched each batch in groups of up to four concurrent MCP calls. We found no extra warm-up, retry or cache maintenance requests.
- We fed each of the 48 saved response sequences through **both** settings with an injected local transport and the original MCP fixture. We preserved tool IDs, model text and usage totals, setting cache counters to zero in both simulations. Across 376 simulated sends and 978 MCP calls, the harness produced matching request bodies after stripping policy, appended each result once and preserved the original stopping point and score. This tests the client. The archive lacks some provider metadata needed to reconstruct every historical HTTP body byte for byte.

## Slack correction

The [shared fixture](../../exp-003/src/v2/fixtures.ts) compared Slack Unix seconds such as `1797604320.000700` lexically against ISO dates such as `2026-12-17T00:00:00.000Z`. The schema described inclusive timestamps without defining a format. Nine valid `slack.get_channel_history` queries returned empty arrays. The original offline control did not exercise these bounds.

The [EXP-004 v2 adapter](../src/history.ts) normalizes both bounds to the fixture's fixed-width Unix format, preserves microseconds and rejects invalid or reversed ranges. Replaying all 489 actions changed exactly nine results. Each now returns all four expected incident messages. The affected attempts were Off in pair 6 and both arms in pairs 9, 16, 19 and 21.

In **pair 9**, Off found the incident through a separate Slack search. On tried a search and a valid date range. Both returned empty results. Its only wrong field was `slackCorroborated`. The other eight affected attempts located the evidence through another route. We cannot infer what On would have answered with the corrected data. We kept its miss and all historical metrics.

The same ISO issue appears in one [EXP-003 V2](../../exp-003/v2/study.json) Dynamic incident attempt at 16 tools. That attempt passed. The 64- and 96-tool attempts used Unix bounds and returned Slack records. The [earlier pilot](../../exp-003/pilot/study.json) omitted arguments, so its history calls cannot be diagnosed from that archive.

## Sensitivity and interpretation

| Included pairs | Requests Off / On | MCP Off / On | Correct Off / On | On cost saving | Median paired change |
| --- | ---: | ---: | ---: | ---: | ---: |
| All 24 | 84 / 104 | 246 / 243 | 12 / 12 | 56.7% | +345 ms |
| 19 without affected pairs | 66 / 82 | 214 / 214 | 7 / 8 | 55.6% | +326 ms |
| 18 without any incident task | 64 / 77 | 211 / 210 | 6 / 7 | 56.4% | +232 ms |

The exclusions change the task mix and preserve both arms of every retained pair. They cannot predict a corrected run. Equal totals in the original pilot do not establish equivalent accuracy.

**What holds up.** The observed traffic cost an estimated $0.0554039 Off and $0.0240055 On. Pricing the exact On token counts at ordinary rates gives $0.0689348. The observed reads and writes therefore saved **65.2% on that fixed traffic**, including the write premium. The **56.7%** difference between independent executions also reflects different paths.

**What remains open.** This pilot cannot tell whether caching itself increased or reduced latency. A separate speed test should replay a fixed set of input histories in both modes, keep generated replies short and comparable, balance order, record actual reads and separate cold openings from warm requests. Measure first-token latency and total time. Keep the independent agent runs as a separate end-to-end comparison.

## Reproduce offline

From `experiments/exp-004` with Node.js 22 or later, run the first two commands without dependencies. The remaining commands use the pinned packages.

```sh
node pilot/check.mjs
node audit/check.mjs
npm ci
npm test
npm run build
npm run report -- --pilot
```

Open `build/pilot/index.html` and expand **Request audit** to jump to pairs 4 and 9. The updated viewer reads the original pilot. A local Chrome installation supports `node tests/browser.mjs build/pilot`.

The [ledger](pairs.csv) uses one row per pair. Each sequence lists the number of requested tools per turn and `F` for a final answer. The token-limited sequence has no `F`. Deltas use On minus Off. `sameFirst` and `samePath` compare ordered tool names, parsed arguments and batch boundaries, ignoring call IDs. `affected` flags both arms when either hit the Slack bug. Times are milliseconds and costs are integer nanodollars. Run `node audit/check.mjs --csv` to regenerate the rows.
