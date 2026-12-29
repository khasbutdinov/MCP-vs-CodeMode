# EXP-003 V2 · Static vs Dynamic Tool Discovery

**Dynamic used 38.3% fewer tokens and answered two fewer questions correctly.** It matched 10 of 24 references. Static matched 12. At 32 tools they tied on accuracy, and Dynamic used fewer tokens and finished faster. At both 64 and 96 tools Dynamic missed the incident fingerprint. **No tested size met the sustained improvement rule.**

[Open the replay](replay.html) · [Model answers](answers.json) · [Attempt CSV](runs.csv) · [Full traces](study.json) · [Summary](summary.json) · [Protocol](PLAN.md) · [First pilot](../pilot/README.md)

## What we ran

On December 28, 2026, we ran one new OpenAI batch from `fd597180c10883191d33340180619423fc7e3ae9` between 14:41:26 and 14:47:54 UTC. Both arms used `gpt-5.4-mini-2026-03-17`, temperature 0, reasoning effort `none` and a local MCP server with synthetic records. The [four questions](study.json), catalog sizes, pair order, arm order, model and limits match the first pilot. Each of the 24 pairs ran once. Each arm went first 12 times. We retained all failures and made no retries.

Static saw every schema on each tool-enabled request. Dynamic started with `discover_tools`. Each keyword query could add up to six tools on the following turn. All 24 Dynamic attempts made exactly one search and received six hits. They could search again. This result describes that observed behavior with this retriever.

The [audit](../audit/README.md) found several ways to obtain a misleading score. We froze the [changes](PLAN.md) before the paid run. We corrected Slack timestamps and parent links, removed a precomputed usage decline, and split three delinquency signals across customer, invoice and subscription records. Independent [SQL](../audit/ledger.sql) verified the same seven refunded customers, four at risk, $218,880 ARR, all 48 health scores and the same ordered top ten. The instructions now explicitly require every refunded customer, numeric USD values, exact Slack citations and ordered results including the cutoff tie break.

The [scripted control](control/runs.csv) ran before the paid batch. All 48 attempts earned 100% on each of the four measures. The script knows the routes. It verifies access and scoring. Only live requests enter the results below.

## Four measures

| Measure | Static | Dynamic |
| --- | ---: | ---: |
| Tool selection, capability F1 | 96.0% | 86.0% |
| Data completeness, mean record recall per required source | 94.5% | 73.4% |
| Calculation, share of derived values correct | 75.7% | 62.5% |
| Final answer, full structured match | 12/24 (50.0%) | 10/24 (41.7%) |
| All target records retrieved | 20/24 | 9/24 |
| Final JSON answers received | 21/24 | 23/24 |

The first four rows are separate, equally weighted means over attempts. Selection credits a required capability once, including failed executions. It excludes discovery, supporting lookups and batches rejected before execution. Completeness counts distinct target IDs from successful calls. It cannot establish how the model used them. Calculation covers arithmetic, joins, deductions and individual scores. Missing answers earn zero for calculation and final accuracy. The final check includes the original scored fields, correct types, exact refund citations and health order. It excludes free-text summaries. See [evidence definitions](../src/v2/evidence.ts) and [grading](../src/v2/grading.ts).

| Question | Arm | Selection | Completeness | Calculation | Final |
| --- | --- | ---: | ---: | ---: | ---: |
| Refund audit | Static | 100.0% | 100.0% | 93.8% | 0/6 |
| Refund audit | Dynamic | 81.0% | 58.3% | 49.3% | 0/6 |
| PR triage | Static | 100.0% | 100.0% | 100.0% | 6/6 |
| PR triage | Dynamic | 100.0% | 100.0% | 100.0% | 6/6 |
| Incident | Static | 95.2% | 100.0% | 100.0% | 6/6 |
| Incident | Dynamic | 85.6% | 83.3% | 91.7% | 4/6 |
| Account health | Static | 88.7% | 77.8% | 9.1% | 0/6 |
| Account health | Dynamic | 77.3% | 51.9% | 9.1% | 0/6 |

The original checker and the corrected checker agreed on all 48 new attempts. The extra requirements did not change a single pass or miss in this batch. The [first pilot](../pilot/README.md) kept field differences only. We cannot reconstruct its answers or apply the four new measures retrospectively. The revised evidence and instructions also prevent attributing a change between batches to one fix.

## When did discovery help?

A size qualifies if Dynamic matches or beats Static on correct answers and improves the chosen resource measure at that size **and every larger tested size**. The joint rule requires both fewer total tokens and a lower median elapsed time. Each row covers four questions per arm, including unsuccessful attempts. Changes are relative to Static.

| Tools | Static matches | Dynamic matches | Static tokens | Dynamic tokens | Token change | Static median | Dynamic median | Time change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 2/4 | 2/4 | 89,872 | 75,864 | −15.6% | 6.70 s | 8.04 s | +20.0% |
| 16 | 2/4 | 2/4 | 65,767 | 68,352 | +3.9% | 5.28 s | 6.71 s | +26.9% |
| 24 | 2/4 | 2/4 | 88,487 | 65,284 | −26.2% | 8.24 s | 8.99 s | +9.1% |
| 32 | 2/4 | 2/4 | 65,794 | 44,125 | −32.9% | 10.00 s | 6.15 s | −38.5% |
| 64 | 2/4 | 1/4 | 99,182 | 43,824 | −55.8% | 6.40 s | 7.09 s | +10.7% |
| 96 | 2/4 | 1/4 | 168,073 | 58,649 | −65.1% | 8.35 s | 7.28 s | −12.7% |

Dynamic used fewer tokens at five sizes. The savings persisted from 24 tools onward, before applying the accuracy condition. At 32 tools the local gain was 32.9% fewer tokens and 38.5% less median time, with two correct answers each. One Static attempt hit the action limit there. At 64 and 96 tools the accuracy condition failed. The first pilot's sustained token threshold of 64 tools did not repeat.

| Question | Both | Static only | Dynamic only | Neither | Dynamic uses fewer tokens | Dynamic faster | Dynamic cheaper |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Refund audit | 0 | 0 | 0 | 6 | 3 | 3 | 6 |
| PR triage | 6 | 0 | 0 | 0 | 6 | 1 | 5 |
| Incident | 4 | 2 | 0 | 0 | 6 | 1 | 2 |
| Account health | 0 | 0 | 0 | 6 | 5 | 5 | 5 |
| All | 10 | 2 | 0 | 12 | 20 | 10 | 18 |

Among the ten pairs where both answers were correct, Dynamic used fewer tokens in all ten (68,458 vs 107,821, down 36.5%). It was faster twice, with a median of 6.53 s vs 5.30 s. This subset consists of six PR questions and four incident questions. It excludes every refund and health attempt. In the full grid, the health task alone accounted for 122,614 of the 221,077 tokens saved, with zero correct answers in either arm.

## What the answers revealed

### Refund audit

All 12 attempts returned a numeric `revenueAtRiskUsd`. All 12 values were wrong. In six answers the at-risk rows already summed to the reference. Four Static attempts failed only the total. The two Dynamic answers with the correct row sum also lacked valid citations. At 12 and 16 tools, all 12 Dynamic `slack.get_thread` calls returned “thread not found”. At 32, 64 and 96 tools the six search results omitted `stripe.list_refunds`. Dynamic retrieved no refund records at those sizes.

| Tools | Static total | Sum of Static risk rows | Static citations | Dynamic total | Sum of Dynamic risk rows | Dynamic citations |
| --- | ---: | ---: | --- | ---: | ---: | --- |
| 12 | $17,760 | $218,880 | Pass | $18,960 | $162,000 | Miss |
| 16 | $17,760 | $162,000 | Miss | $18,960 | $218,880 | Miss |
| 24 | $17,760 | $218,880 | Pass | $18,360 | $218,880 | Miss |
| 32 | $20,160 | $218,880 | Pass | $5,700 | $56,880 | Miss |
| 64 | $18,360 | $229,680 | Miss | $0 | $0 | Miss |
| 96 | $20,160 | $218,880 | Pass | $0 | No rows | Miss |

For example, in pair 1 Static returned $50,400, $52,560, $56,880 and $59,040 for the four at-risk customers. The sum is $218,880. Its reported $17,760 earned zero on that check, leaving 23/24 calculations correct. The [answer record](answers.json) contains both the raw text and the recomputed sum. These values establish the inconsistency. They cannot explain the model's internal arithmetic.

### Account health

All eight completed answers omitted at least two of the correct top ten. None failed solely on order. At 16 tools Static retrieved every target record, counted 48 customers, missed Paperkite and Pebble Pine, and reported only one of ten scores correctly. For Cobalt Freight it returned 55 instead of 83. At 32, 64 and 96 tools Dynamic counted 2, 2 and 1 customers respectively. At every size above 12 its search omitted `telemetry.query_metrics` and it retrieved zero of 96 usage windows.

Four attempts stopped without a final answer. We preserved the last assistant message for each. The 64-action cap includes discovery. A proposed batch that would exceed the cap is rejected as a whole. A token stop can occur before sending the next model request.

| Pair | Tools | Arm | Reason | Observed trace |
| ---: | ---: | --- | --- | --- |
| 4 | 32 | Static | Action cap | Two calls ran. The next message requested 96 telemetry calls. |
| 8 | 24 | Static | Action cap | Static had all 96 windows by turn two, then repeated 46 lookups. After 52 actions it requested 22 more. |
| 16 | 96 | Static | Token budget | After six messages and 74,402 input tokens, the next input estimate would exceed the 100,000-token allowance. |
| 22 | 12 | Dynamic | Action cap | 47 actions ran, including discovery. The next message requested 22 more. |

### Incident and PR triage

Both arms matched all six PR attempts. The two Static-only wins were incident pairs 11 and 15. At both 96 and 64 tools Dynamic searched for `spike errors deployments slack commits production deployment search`. Its six results omitted telemetry. It made no second search. It returned `webhook-ingest:HMAC verification failed` instead of the canonical fingerprint `hmac_verification_failed`. The deployment, commit and Slack flag were correct. The mismatch was in the requested identifier, even though the description pointed to the same failure.

A [local replay](../tests/v2-pilot.test.ts) reproduced both result lists. A separate offline query for `telemetry errors` surfaced `telemetry.query_errors` at both sizes. This checks discoverability only. We did not submit the hint to the model or change either result. At 24 tools Dynamic passed even though it never retrieved the deployment record. Its Slack and commit lookups provided overlapping information. The separate coverage measure makes this visible.

## Requests, cost and limits

| Measure | Static | Dynamic |
| --- | ---: | ---: |
| OpenAI requests | 87 | 109 |
| Discovery searches | 0 | 24 |
| Executed MCP calls | 344 | 272 |
| Recoverable MCP errors | 1 | 18 |
| Attempts ending without a final answer | 3 | 1 |
| Input tokens including cached | 558,256 | 342,797 |
| Cached input tokens | 296,832 | 155,264 |
| Output tokens | 18,919 | 13,301 |
| Total tokens | 577,175 | 356,098 |
| Median elapsed time per attempt | 6.68 s | 6.95 s |
| Estimated cost with cache hits | $0.30347 | $0.21215 |
| Full-rate budget calculation | $0.50383 | $0.31695 |

All 196 requests returned usage and assistant messages. There were 152 messages requesting tools and 44 final answers. We observed 12 failed Slack thread lookups and six invalid deployment calls on Dynamic, plus one invalid subscription call on Static. The offline test replayed 616 MCP calls and 24 searches against the local catalogs and verified record IDs, errors and visibility.

We estimate **$0.51561** after cache discounts. The conservative budget calculation was **$0.82078 of $2.00**. We reserved $0.294 before each pair. Rates per million tokens were $0.75 for uncached input, $0.075 for cached input and $4.50 for output. [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini) supplies the rates. These figures use recorded usage and may differ from the invoice. Calls in the next table count OpenAI requests.

| Tools | Static calls | Dynamic calls | Searches | Static cached | Dynamic cached | Static cost | Dynamic cost | Cost change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 14 | 18 | 4 | 46,208 | 41,344 | $0.04511 | $0.04309 | −4.5% |
| 16 | 14 | 17 | 4 | 19,328 | 26,752 | $0.04290 | $0.04098 | −4.5% |
| 24 | 14 | 18 | 4 | 35,328 | 17,024 | $0.05851 | $0.04831 | −17.4% |
| 32 | 14 | 16 | 4 | 31,104 | 17,920 | $0.04854 | $0.02663 | −45.1% |
| 64 | 14 | 19 | 4 | 60,416 | 20,352 | $0.04061 | $0.02459 | −39.4% |
| 96 | 17 | 21 | 4 | 104,448 | 31,872 | $0.06780 | $0.02854 | −57.9% |

## Reading the evidence

This pilot has four distinct questions, one pair per question at each size, and one retriever. The added tools at 64 and 96 are in other domains. Time includes model requests and tool execution. Prompt caching, request order, task mix and early exits can all affect elapsed time and cost. The dataset supports a comparison of these attempts. It cannot establish a universal catalog threshold or predict the effect of teaching the agent to refine its searches.

[Open the standalone HTML](replay.html) to switch between the six catalog sizes and four questions. The four scores can cover the selected size or all 24 pairs. Expand **Model answer**, **Scoring details**, **Evidence and missing records** or an **Assistant message**. Each turn includes the model text or tool calls. The [answers file](answers.json) has one record per attempt, including four null answers with an error and the last message. The [study](study.json) contains all messages, arguments, evidence IDs, usage and timing. It excludes credentials, HTTP headers and full tool result bodies.

From `experiments/exp-003` with Node.js 22 or later, `node v2/check.mjs` recomputes the totals, costs and thresholds offline without dependencies. The remaining checks use the pinned dependencies and a Node version with `node:sqlite` enabled, such as Node.js 24 or 25. The browser test requires local Chrome.

```sh
npm ci
npm run control:v2
npm run audit:scores
npm test
npm run typecheck
npm run lint
node tests/v2-browser.mjs
```

The mock command writes to `build/v2`. The original preflight [study](control/study.json), [summary](control/summary.json) and [CSV](control/runs.csv) are archived separately. The tests compare the saved answers and replay with the live capture, recompute grades, and run recorded arguments through MCP without a model request.

## Pair ledger

S means Static and D means Dynamic. Times in both tables are seconds. The first table uses medians and totals over six sizes per question. The second follows capture order.

| Question | Static matches | Dynamic matches | Tokens S | Tokens D | Time S | Time D | MCP S | MCP D | Searches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Refund audit | 0 | 0 | 166,848 | 125,643 | 9.49 | 8.25 | 104 | 64 | 6 |
| PR triage | 6 | 6 | 72,442 | 42,176 | 5.00 | 6.53 | 73 | 53 | 6 |
| Incident | 6 | 4 | 75,025 | 48,033 | 5.92 | 7.80 | 30 | 38 | 6 |
| Account health | 0 | 0 | 262,860 | 140,246 | 11.28 | 6.11 | 137 | 117 | 6 |

| Pair | Tools | Question | First | Static | Dynamic | Tokens S | Tokens D | Seconds S | Seconds D | Requests S / D | Searches |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 12 | Refund audit | S | Miss | Miss | 24,207 | 24,763 | 9.38 | 8.53 | 4 / 5 | 1 |
| 2 | 16 | PR triage | S | Pass | Pass | 8,266 | 6,804 | 4.58 | 7.08 | 3 / 4 | 1 |
| 3 | 24 | Incident | D | Pass | Pass | 8,154 | 7,599 | 6.88 | 8.04 | 3 / 5 | 1 |
| 4 | 32 | Account health | D | tool_limit | Miss | 16,952 | 14,229 | 15.49 | 6.11 | 2 / 4 | 1 |
| 5 | 64 | Refund audit | S | Miss | Miss | 20,726 | 13,153 | 7.05 | 7.36 | 3 / 5 | 1 |
| 6 | 96 | PR triage | S | Pass | Pass | 20,753 | 6,721 | 5.50 | 6.59 | 3 / 4 | 1 |
| 7 | 16 | Incident | D | Pass | Pass | 7,182 | 6,482 | 5.27 | 6.34 | 3 / 4 | 1 |
| 8 | 24 | Account health | S | tool_limit | Miss | 54,878 | 32,905 | 19.28 | 12.31 | 5 / 4 | 1 |
| 9 | 32 | Refund audit | S | Miss | Miss | 23,832 | 17,214 | 12.84 | 6.19 | 5 / 4 | 1 |
| 10 | 64 | PR triage | D | Pass | Pass | 15,568 | 7,602 | 5.32 | 6.83 | 3 / 4 | 1 |
| 11 | 96 | Incident | D | Pass | Miss | 19,627 | 12,907 | 5.53 | 13.55 | 3 / 8 | 1 |
| 12 | 12 | PR triage | D | Pass | Pass | 7,330 | 6,846 | 4.49 | 6.46 | 3 / 4 | 1 |
| 13 | 24 | Refund audit | D | Miss | Miss | 16,196 | 17,186 | 9.60 | 9.94 | 3 / 5 | 1 |
| 14 | 32 | PR triage | D | Pass | Pass | 11,266 | 6,609 | 4.68 | 5.88 | 3 / 4 | 1 |
| 15 | 64 | Incident | S | Pass | Miss | 20,019 | 8,844 | 6.32 | 9.47 | 4 / 6 | 1 |
| 16 | 96 | Account health | S | token_limit | Miss | 75,894 | 19,990 | 14.13 | 6.11 | 6 / 5 | 1 |
| 17 | 12 | Incident | S | Pass | Pass | 6,299 | 6,128 | 4.97 | 7.56 | 3 / 4 | 1 |
| 18 | 16 | Account health | S | Miss | Miss | 20,231 | 20,770 | 5.29 | 4.44 | 3 / 3 | 1 |
| 19 | 32 | Incident | S | Pass | Pass | 13,744 | 6,073 | 7.17 | 6.38 | 4 / 4 | 1 |
| 20 | 64 | Account health | D | Miss | Miss | 42,869 | 14,225 | 6.49 | 5.43 | 4 / 4 | 1 |
| 21 | 96 | Refund audit | D | Miss | Miss | 51,799 | 19,031 | 11.16 | 7.97 | 5 / 4 | 1 |
| 22 | 12 | Account health | D | Miss | tool_limit | 52,036 | 38,127 | 8.44 | 15.11 | 4 / 5 | 1 |
| 23 | 16 | Refund audit | D | Miss | Miss | 30,088 | 34,296 | 8.95 | 12.71 | 5 / 6 | 1 |
| 24 | 24 | PR triage | S | Pass | Pass | 9,259 | 7,594 | 5.54 | 5.46 | 3 / 4 | 1 |
