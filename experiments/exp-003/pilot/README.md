# EXP-003 · When did dynamic tool discovery pay off?

**64 tools was the first tested size where Dynamic used fewer tokens, preserved the number of correct answers and kept that advantage at the next size. Static had the lower median time at all six sizes.** We found no crossover for latency or for tokens and latency together.

[Interactive replay](replay.html) · [Protocol](../PLAN.md) · [48 attempts](runs.csv) · [Turn traces](study.json) · [Size summaries](summary.json) · [Offline verification](check.mjs)

## What ran

On December 28, 2026, from 01:47:58 to 01:53:02 UTC, we made 182 paid OpenAI requests using `gpt-5.4-mini-2026-03-17`. The runner finished 24 pairs with no retries or terminal errors. All 48 attempts returned answers. The underlying MCP tools served seeded synthetic records in memory. No external customer systems were queried.

We used the [protocol](../PLAN.md) frozen at `85441648c25aa5ec43c52e7886f4ff75353e5c12`. The clean source checkout for capture was `7faf0e93735c6b11c95a91bea0f0a4585a72ec5d`. The second commit added the scripted control. The runner, model, tasks, limits and decision rule were unchanged.

Static sent the full catalog on each tool-enabled turn. Dynamic started with `discover_tools`. The model wrote its own queries and received up to six names per search, with the corresponding schemas available on later turns. Each arm ran first twice per size and three times per question. The four EXP-001 questions each ran once per size and method.

## Where the crossover occurred

A size qualifies if Dynamic matches at least as many answers as Static and reduces the chosen metric at that size and every larger tested size. Token counts sum inputs and outputs across all turns and all four attempts per arm. Times are medians over those four attempts. Percentages show the change from Static to Dynamic, computed before rounding.

| Tools | Static matches | Dynamic matches | Static tokens | Dynamic tokens | Token change | Static median | Dynamic median | Time change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 2/4 | 2/4 | 53,332 | 55,728 | +4.5% | 3.90 s | 5.39 s | +38.0% |
| 16 | 2/4 | 2/4 | 62,172 | 87,520 | +40.8% | 4.76 s | 6.86 s | +44.3% |
| 24 | 2/4 | 1/4 | 78,214 | 55,009 | −29.7% | 5.44 s | 5.45 s | +0.3% |
| 32 | 2/4 | 2/4 | 65,032 | 68,037 | +4.6% | 6.09 s | 7.30 s | +19.9% |
| 64 | 2/4 | 2/4 | 107,423 | 37,963 | −64.7% | 5.90 s | 6.34 s | +7.5% |
| 96 | 2/4 | 2/4 | 111,652 | 58,926 | −47.2% | 5.38 s | 6.07 s | +12.7% |

At 24 tools Dynamic saved tokens and lost one match. At 32 it used more tokens despite equal scores. At both 64 and 96 it solved the same two questions as Static. The 24-tool median difference was only 19 ms. We had one attempt per question at each size, so the sign of a small difference is weak evidence.

**Scope.** The original catalog ends at 32. We added working read-only APIs from other domains at 64 and 96. This changed catalog size, schema volume and the mix of related tools together. We did not test sizes between 32 and 64. The result applies to this model, retriever, set of questions and sequence of catalogs.

## What happened on the same questions

| Question | Both | Static only | Dynamic only | Neither | Dynamic uses fewer tokens | Dynamic faster | Dynamic cheaper |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Refund audit | 0 | 0 | 0 | 6 | 3 | 3 | 3 |
| PR triage | 6 | 0 | 0 | 0 | 5 | 0 | 5 |
| Incident | 5 | 1 | 0 | 0 | 6 | 0 | 3 |
| Account health | 0 | 0 | 0 | 6 | 4 | 1 | 4 |
| All | 11 | 1 | 0 | 12 | 18 | 4 | 15 |

Static passed 12/24 attempts (50.0%) and Dynamic passed 11/24 (45.8%). The only difference in correctness came from the 24-tool incident. Both methods missed `revenueAtRiskUsd` on all six refund audits and `ranked` on all six account health tasks. There were four distinct questions. Repeating them across six catalogs does not give 24 independent tasks.

**On the 11 pairs where both answers passed**, Dynamic used 71,201 tokens against 129,495 for Static, a 45.0% reduction. Dynamic used fewer tokens in 10 of those pairs. Static was faster in all 11. All four Dynamic speed wins in the full pilot were on pairs where both answers missed.

The primary totals include failed answers, as planned. At 64 tools, the refund and account health pairs accounted for 51,950 of the 69,460 tokens saved (74.8%). Neither method solved those questions. The comparison restricted to correct answers is a descriptive check and selects only PR triage and incident tasks.

## Three traces worth inspecting

1. **A missing tool at 24 tools, pair 3.** Dynamic queried `incident spike errors deployments slack commits production deploys fingerprints`. The six results included `slack.get_channel_history` and `slack.get_thread`. They omitted `slack.search_messages`. The model called channel history three times, never searched the catalog again and missed only `slackCorroborated`. Static used message search and passed. Replaying that exact query offline put message search in the first six at 12 and 16 tools and outside the first six at 24, 32, 64 and 96. The model used other queries at those larger sizes. This isolates a retrieval difference. A different final answer with a different tool set remains untested.
2. **48 lookups versus one list call at 16 tools, pair 18.** Dynamic discovered `stripe.get_customer` and missed `stripe.list_customers` in its only search. It made 48 individual customer lookups in one model turn. Static called the list endpoint once. Dynamic used 44,420 tokens against 20,948 for Static. Both missed the ranking field.
3. **Smaller requests with an extra turn at 96 tools, pair 6.** Both methods passed PR triage. Dynamic used 6,717 tokens and four model requests. Static used 20,768 tokens and three requests. Dynamic took 6.38 seconds against 5.48 seconds for Static.

## Usage and cost

| Measurement across all 24 attempts per arm | Static | Dynamic |
| --- | ---: | ---: |
| Full matches | 12 | 11 |
| Median elapsed time | 5.01 s | 6.14 s |
| Elapsed time, summed | 139.64 s | 162.76 s |
| Time awaiting model responses, summed | 139.15 s | 162.41 s |
| OpenAI requests | 81 | 101 |
| Catalog searches | 0 | 28 |
| MCP data calls | 246 | 255 |
| MCP calls returning errors | 0 | 39 |
| Terminal errors | 0 | 0 |
| Input tokens, including cached input | 465,811 | 350,661 |
| Cached input tokens | 203,136 | 121,856 |
| Output tokens | 12,014 | 12,522 |
| Total tokens | 477,825 | 363,183 |
| Cost at full input rates | $0.40342 | $0.31934 |
| Estimated cost with recorded caching | $0.26630 | $0.23709 |

Dynamic used **24.0% fewer tokens** across all attempts. Estimated cost fell **11.0%**. Static had more cached input. Dynamic made 20 additional requests to the model. The 28 searches themselves took about 12.5 ms in total locally. Across both arms over 99% of the measured time was spent waiting for model calls, including network time. This comparison cannot separate provider queueing, network latency and inference.

The calls below are OpenAI requests. Cached counts are input tokens. Cost estimates include recorded cache hits.

| Tools | Static calls | Dynamic calls | Searches | Static cached | Dynamic cached | Static cost | Dynamic cost | Cost change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 12 | 16 | 7 | 14,720 | 24,448 | $0.03598 | $0.03290 | −8.5% |
| 16 | 13 | 17 | 4 | 22,272 | 13,952 | $0.03821 | $0.06767 | +77.1% |
| 24 | 14 | 17 | 4 | 28,288 | 25,088 | $0.04848 | $0.03158 | −34.8% |
| 32 | 14 | 19 | 5 | 29,952 | 26,112 | $0.03714 | $0.04133 | +11.3% |
| 64 | 15 | 16 | 4 | 68,992 | 15,104 | $0.04022 | $0.02578 | −35.9% |
| 96 | 13 | 16 | 4 | 38,912 | 17,152 | $0.06628 | $0.03783 | −42.9% |

The runner counted every input token at the full rate for the budget guard. That gave **$0.722766 against the $2 cap**. Including observed cache hits gives an estimated **$0.5033964** for the whole pilot. The provider invoice may differ. The calculation uses $0.75 per million uncached input tokens, $0.075 per million cached input tokens and $4.50 per million output tokens. [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

### Tool errors and limits

Dynamic made a single catalog search in 22 attempts. Two attempts used multiple searches. Every search returned at least one result. Five Dynamic attempts encountered data tool errors. The runner retained those errors and the model continued. No attempt reached the 20-turn or 64-action ceiling. The largest observed counts were six turns and 54 actions.

| Pair | Tools | Question | Tool returning errors | Count |
| ---: | ---: | --- | --- | ---: |
| 1 | 12 | Refund audit | `slack.get_thread` | 6 |
| 4 | 32 | Account health | `stripe.get_customer` | 1 |
| 9 | 32 | Refund audit | `slack.get_thread` | 7 |
| 20 | 64 | Account health | `stripe.get_customer` | 18 |
| 23 | 16 | Refund audit | `slack.get_thread` | 7 |

The trace records the tool name and error flag. We cannot distinguish invalid arguments from missing records for those individual calls. The [original checker](../../exp-001/src/lib/engines/compare.ts) compares structured fields against the seeded reference. It normalizes array order and excludes the prose summary. It does not separately validate ranking order or the quality of every Slack citation. The archive retains differing field names and discovery queries. It omits credentials, model answers, MCP arguments and tool payloads.

## Comparison with the offline control

At 32 tools the [scripted route](../control/README.md) estimated 18.8% fewer tokens for Dynamic. In the live pilot Dynamic used 4.6% more. The script knew what tools to look for and followed a fixed data route. The model chose its own searches, filters and follow-up calls. The control used local serialization estimates. This pilot uses provider-reported usage. The control verified that the runner worked. Its percentage did not predict the paid outcome.

## Complete paired log

S means Static and D means Dynamic. Pair numbers follow capture order. Time is in seconds. The [CSV](runs.csv) includes mismatched field names and exact elapsed milliseconds. The [replay](replay.html) shows the searches, matching tools and actions on each turn.

| Pair | Tools | Question | First | Static | Dynamic | Tokens S | Tokens D | Seconds S | Seconds D | Requests S / D | Searches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 12 | Refund audit | S | Miss | Miss | 22,707 | 27,915 | 8.37 | 10.03 | 3 / 5 | 1 |
| 2 | 16 | PR triage | S | Pass | Pass | 8,281 | 6,804 | 4.92 | 5.95 | 3 / 4 | 1 |
| 3 | 24 | Incident | D | Pass | Miss | 8,169 | 7,887 | 4.26 | 9.41 | 3 / 5 | 1 |
| 4 | 32 | Account health | D | Miss | Miss | 23,166 | 23,332 | 7.34 | 7.44 | 3 / 5 | 2 |
| 5 | 64 | Refund audit | S | Miss | Miss | 39,988 | 11,124 | 7.90 | 6.93 | 5 / 4 | 1 |
| 6 | 96 | PR triage | S | Pass | Pass | 20,768 | 6,717 | 5.48 | 6.38 | 3 / 4 | 1 |
| 7 | 16 | Incident | D | Pass | Pass | 7,267 | 6,464 | 4.60 | 5.75 | 3 / 4 | 1 |
| 8 | 24 | Account health | S | Miss | Miss | 31,591 | 19,761 | 9.83 | 5.22 | 4 / 4 | 1 |
| 9 | 32 | Refund audit | S | Miss | Miss | 22,179 | 32,402 | 10.35 | 10.39 | 5 / 6 | 1 |
| 10 | 64 | PR triage | D | Pass | Pass | 15,583 | 6,720 | 5.10 | 5.74 | 3 / 4 | 1 |
| 11 | 96 | Incident | D | Pass | Pass | 20,425 | 5,519 | 5.29 | 5.67 | 3 / 4 | 1 |
| 12 | 12 | PR triage | D | Pass | Pass | 7,345 | 8,087 | 3.82 | 5.69 | 3 / 4 | 1 |
| 13 | 24 | Refund audit | D | Miss | Miss | 29,180 | 20,733 | 6.61 | 5.69 | 4 / 4 | 1 |
| 14 | 32 | PR triage | D | Pass | Pass | 10,399 | 6,470 | 4.83 | 6.33 | 3 / 4 | 1 |
| 15 | 64 | Incident | S | Pass | Pass | 14,475 | 5,828 | 4.47 | 5.75 | 3 / 4 | 1 |
| 16 | 96 | Account health | S | Miss | Miss | 31,073 | 21,895 | 3.66 | 5.75 | 2 / 4 | 1 |
| 17 | 12 | Incident | S | Pass | Pass | 6,390 | 6,131 | 3.78 | 5.09 | 3 / 4 | 1 |
| 18 | 16 | Account health | S | Miss | Miss | 20,948 | 44,420 | 4.29 | 7.78 | 3 / 4 | 1 |
| 19 | 32 | Incident | S | Pass | Pass | 9,288 | 5,833 | 4.39 | 7.16 | 3 / 4 | 1 |
| 20 | 64 | Account health | D | Miss | Miss | 37,377 | 14,291 | 6.70 | 8.37 | 4 / 4 | 1 |
| 21 | 96 | Refund audit | D | Miss | Miss | 39,386 | 24,795 | 8.95 | 6.64 | 5 / 4 | 1 |
| 22 | 12 | Account health | D | Miss | Miss | 16,890 | 13,595 | 3.98 | 4.31 | 3 / 3 | 4 |
| 23 | 16 | Refund audit | D | Miss | Miss | 25,676 | 29,832 | 6.48 | 10.23 | 4 / 5 | 1 |
| 24 | 24 | PR triage | S | Pass | Pass | 9,274 | 6,628 | 4.25 | 5.06 | 3 / 4 | 1 |

## Verify without paying

From `experiments/exp-003` run `node pilot/check.mjs` with Node.js 22 or newer. It uses only local files and built-in modules. It checks the replay and CSV against the trace, sums usage from all 182 requests, checks visibility on every turn, recomputes the three thresholds, and prints the paired outcomes and cost estimates. It cannot rescore discarded model answers.

After `npm ci`, `npm test` also checks the recorded run order and replays all search queries against the original catalogs. The [incident test](../tests/pilot.test.ts) repeats the same phrase across all six catalog sizes. Opening the HTML or running these tests makes no paid requests.
