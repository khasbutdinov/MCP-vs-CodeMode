# EXP-004 · MCP with vs without Prompt Caching

**Cache on cost 56.7% less for the full batch. Both arms answered 12 of 24 tasks correctly.** Cache on was cheaper in 23 pairs and faster in eight. Median elapsed time rose from 4.20 s to 5.28 s. The pilot met its [cost and accuracy rule](../PLAN.md). We found no end-to-end speed advantage.

[Interactive replay](replay.html) · [Model answers](answers.json) · [All attempts](runs.csv) · [Per-request usage](turns.csv) · [Full traces](study.json) · [Offline audit](check.mjs)

## Main result

We ran 24 pairs between 19:39:43 and 19:44:05 UTC on December 28, 2026. All 188 OpenAI requests returned usage and a message. The provider reported zero reads and writes on all 84 Off requests. On read cached input on 100 of 104 requests.

| Measure | Cache off | Cache on |
| --- | ---: | ---: |
| Correct answers | 12/24 | 12/24 |
| OpenAI requests | 84 | 104 |
| Executed MCP calls | 246 | 243 |
| Tool errors | 0 | 1 |
| Input tokens | 495,824 | 632,308 |
| Ordinary input | 495,824 | 312 |
| Write tokens | 0 | 103,916 |
| Read tokens | 0 | 528,080 |
| Output tokens | 11,643 | 11,408 |
| Token hit rate | 0.0% | 83.5% |
| Request hits | 0/84 | 100/104 |
| Total estimated cost | $0.0554039 | $0.0240055 |
| Same traffic at ordinary rates | $0.0554039 | $0.0689348 |
| Median time | 4.20 s | 5.28 s |

The estimated total was **$0.0794094 of the $1 budget**. The guard charged every input token at the higher write rate and counted $0.152542 against the cap. The [standard model rates](https://developers.openai.com/api/docs/models/gpt-6-luna) in the protocol are $0.10 per million ordinary input tokens, $0.01 per million read tokens, $0.125 per million write tokens and $0.50 per million output tokens. These estimates use provider usage. The invoice may differ.

## Why 56.7% and 65.2% are both useful

| Calculation | USD |
| --- | ---: |
| Observed Off traffic at ordinary rates | $0.0554039 |
| On traffic at ordinary rates | $0.0689348 |
| Discount on 528,080 read tokens | −$0.0475272 |
| Premium on 103,916 write tokens | +$0.0025979 |
| On traffic at recorded rates | $0.0240055 |

**56.7%** compares the two independent executions. The bill fell by $0.0313984. **65.2%** is the direct price reduction on the On requests alone, holding input and output volumes fixed. Reads saved $0.0449293 after write premiums. On consumed 27.5% more input tokens and made 20 more model requests, which reduced the observed saving. The data cannot establish why the model took different paths.

The On median was 25.9% higher. The median of the 24 within-pair differences was +0.345 s. This differs from subtracting two group medians. On needed more model turns in 12 pairs, the same number in six and fewer in six. The number of executed MCP calls was similar.

## Where reuse happened

| On traffic | Requests | Hits | Input | Reads | Writes | Token hit rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First round, opening | 4 | 0 | 9,716 | 0 | 9,704 | 0.0% |
| Rounds 2–6, opening | 20 | 20 | 48,580 | 48,520 | 0 | 99.9% |
| All follow-ups | 80 | 80 | 574,012 | 479,560 | 94,212 | 83.5% |

On recorded no reads on the first four opening requests. Every later opening request and every follow-up had at least one read. This distinction matters because a multi-turn agent can reuse context within a task even on the first encounter with a question. The API reports the length of a reused prefix. It does not identify the exact fraction attributable to tool definitions.

The first round saved 3.4% in total. Across rounds two through six, On cost 64.4% less. Those figures include different amounts of work. In round one On made twice as many model requests as Off. In pair 4, the only pair where On cost more, On made eight model calls and Off made three.

| Group | Off correct | On correct | Requests off / on | Off cost | On cost | Savings | Off median | On median | On read share |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Round 1 | 2/4 | 2/4 | 12 / 24 | $0.0069983 | $0.006757285 | 3.4% | 3.74 s | 7.52 s | 78.0% |
| Round 2 | 2/4 | 3/4 | 13 / 19 | $0.0079327 | $0.004274810 | 46.1% | 3.73 s | 5.79 s | 80.6% |
| Round 3 | 2/4 | 1/4 | 13 / 16 | $0.007772 | $0.003565865 | 54.1% | 4.61 s | 4.54 s | 87.2% |
| Round 4 | 2/4 | 2/4 | 12 / 15 | $0.0070631 | $0.0026262 | 62.8% | 3.48 s | 5.25 s | 88.9% |
| Round 5 | 2/4 | 2/4 | 17 / 12 | $0.012776 | $0.003262755 | 74.5% | 4.69 s | 4.73 s | 72.5% |
| Round 6 | 2/4 | 2/4 | 17 / 18 | $0.0128618 | $0.003518585 | 72.6% | 6.08 s | 5.94 s | 91.4% |

## Quality and failures

| Group | Off correct | On correct | Requests off / on | Off cost | On cost | Savings | Off median | On median | On read share |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Refund audit | 0/6 | 1/6 | 24 / 32 | $0.0189975 | $0.008874090 | 53.3% | 6.81 s | 7.35 s | 81.9% |
| PR triage | 6/6 | 6/6 | 19 / 19 | $0.0077163 | $0.003593795 | 53.4% | 3.55 s | 3.73 s | 78.1% |
| Incident | 6/6 | 5/6 | 20 / 27 | $0.0073623 | $0.003066195 | 58.4% | 4.55 s | 6.26 s | 88.2% |
| Account health | 0/6 | 0/6 | 21 / 26 | $0.0213278 | $0.008471420 | 60.3% | 3.49 s | 4.54 s | 84.7% |

| V2 measure | Cache off | Cache on |
| --- | ---: | ---: |
| Tool selection F1 | 100.0% | 99.4% |
| Data completeness | 100.0% | 98.6% |
| Calculation checks | 78.2% | 75.4% |
| Final answer | 50.0% | 50.0% |

The [four measures](../../exp-003/v2/PLAN.md) are separate averages over 24 attempts per arm. Both arms passed 11 pairs and missed 11 pairs. They disagreed twice.

- **Pair 8, refund audit.** Both retrieved all required records. On returned the correct $218,880 ARR and passed. Off reported $213,600 even though its own at-risk rows summed to $218,880. Its at-risk count was also wrong.
- **Pair 9, incident.** Off passed. On retrieved the error group and deployment but missed the corroborating Slack record, then reported `slackCorroborated: false`. An unrelated pull request lookup returned the only MCP error.
- **Pair 22, account health.** Both missed. On collected every target record. After seven model requests, 16 MCP actions and 85,853 input tokens, the next request would have exceeded the local estimate for the 100,000-token allowance. We retained the last assistant message and counted the missing final answer as a miss.

Every health attempt retrieved the target records. All 11 completed health answers counted 48 accounts, but each missed at least two members of the top ten. In pair 23 the Off refund answer got every calculation right and failed the Slack citation check. Across the full study, we saved 47 final answers and one terminal attempt.

**Sensitivity checks.** In the 11 pairs where both answers were correct, On was cheaper in all 11 and faster in two. Total cost fell 54.1% for that subset, which consists only of PR and incident tasks. Dropping the single pair with a terminal stop leaves 23 pairs with 12 passes per arm and 54.2% lower cost for On. Neither subset replaces the full result.

## What changed between arms

We ran [the frozen protocol](../PLAN.md) on the OpenAI Responses API with `gpt-6-luna`, standard processing and reasoning effort `none`. The [offline control](../control/README.md) passed first. The source revision for the paid capture was `bcfb3cbda2d39e9048486491d0939435d02224a0`. Each arm started first three times per task. We ran the schedule sequentially, with fresh conversations, a shared batch routing key and no additional warm-up or retries.

Both arms had 32 static MCP tools, the same four EXP-003 V2 questions and the same corrected fixtures and scoring. The only difference in initial requests was the cache mode. All 24 opening request pairs matched after removing the policy, including the order of tool definitions and user text. Off used explicit mode with no breakpoints. On used implicit mode with a 30-minute lifetime. The [OpenAI caching guide](https://developers.openai.com/api/docs/guides/prompt-caching) describes both settings.

Each task was executed independently. Once the model generated different actions, the prompts that followed could also differ. We retain the actual cost of those differences. A separate calculation reprices the On requests at ordinary input rates to isolate the effect of cache prices on the same work.

## Reproduce offline

From `experiments/exp-004` run `node pilot/check.mjs` with Node.js 22 or later. It recomputes the bill in integer nanodollars and checks the schedule, usage, answers, CSV exports and embedded replay. For MCP replay, install the pinned dependencies and run `npm test`. For a local Chrome check, run `node tests/browser.mjs pilot` after building. No provider access is required for these checks.

[Complete study](study.json) · [Summary by arm and question](summary.json) · [Attempts](runs.csv) · [Individual requests](turns.csv) · [Model answers](answers.json) · [Independent calculation](check.mjs)

The sample includes only four distinct questions repeated six times. It describes this workload, model and run order. It cannot establish that caching changes reasoning, that timing differences will persist, or that the same hit rate will apply to changing questions and tool catalogs. The API reported an alias. We recorded that value on every turn. The earlier EXP-003 study used a different model, so its results are separate.

## Pair ledger

Costs include writes and reads. Times are seconds. First indicates which arm ran first. The final column is the fraction of On input tokens read from cache.

| Pair | Round | Question | First | Off | On | Requests off / on | Off cost | On cost | Off s | On s | On read share |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | Refund audit | off | Miss | Miss | 4 / 8 | $0.0022554 | $0.002233910 | 9.95 | 10.31 | 79.9% |
| 2 | 1 | PR triage | on | Pass | Pass | 3 / 3 | $0.0011945 | $0.000911820 | 3.96 | 3.71 | 50.6% |
| 3 | 1 | Incident | off | Pass | Pass | 2 / 5 | $0.0007042 | $0.000692690 | 3.42 | 6.00 | 76.7% |
| 4 | 1 | Account health | on | Miss | Miss | 3 / 8 | $0.0028442 | $0.002918865 | 3.51 | 9.03 | 80.5% |
| 5 | 2 | PR triage | off | Pass | Pass | 3 / 3 | $0.0012582 | $0.000664270 | 3.28 | 3.66 | 73.5% |
| 6 | 2 | Incident | on | Pass | Pass | 4 / 7 | $0.0015205 | $0.000545250 | 5.02 | 11.78 | 93.6% |
| 7 | 2 | Account health | off | Miss | Miss | 3 / 3 | $0.0028372 | $0.001551980 | 3.30 | 3.29 | 63.6% |
| 8 | 2 | Refund audit | on | Miss | Pass | 3 / 6 | $0.0023168 | $0.001513310 | 4.16 | 7.91 | 86.2% |
| 9 | 3 | Incident | on | Pass | Miss | 4 / 3 | $0.0014517 | $0.000408055 | 6.59 | 4.68 | 88.2% |
| 10 | 3 | Account health | off | Miss | Miss | 2 / 3 | $0.0016187 | $0.000770225 | 2.76 | 4.41 | 91.8% |
| 11 | 3 | Refund audit | on | Miss | Miss | 4 / 7 | $0.0034394 | $0.001678310 | 5.60 | 8.33 | 88.0% |
| 12 | 3 | PR triage | off | Pass | Pass | 3 / 3 | $0.0012622 | $0.000709275 | 3.61 | 3.74 | 70.8% |
| 13 | 4 | Account health | on | Miss | Miss | 3 / 3 | $0.0028407 | $0.000429130 | 3.46 | 3.79 | 100.0% |
| 14 | 4 | Refund audit | off | Miss | Miss | 3 / 4 | $0.0018235 | $0.001090270 | 6.12 | 6.72 | 76.6% |
| 15 | 4 | PR triage | on | Pass | Pass | 3 / 3 | $0.0012582 | $0.000562335 | 3.50 | 3.64 | 79.3% |
| 16 | 4 | Incident | off | Pass | Pass | 3 / 5 | $0.0011407 | $0.000544465 | 3.45 | 6.74 | 91.0% |
| 17 | 5 | Refund audit | off | Miss | Miss | 5 / 4 | $0.0045878 | $0.001109805 | 8.68 | 6.79 | 79.5% |
| 18 | 5 | PR triage | on | Pass | Pass | 4 / 3 | $0.001481 | $0.000307980 | 4.23 | 3.95 | 99.9% |
| 19 | 5 | Incident | off | Pass | Pass | 4 / 3 | $0.0014799 | $0.000415855 | 4.45 | 4.78 | 87.0% |
| 20 | 5 | Account health | on | Miss | Miss | 4 / 2 | $0.0052273 | $0.001429115 | 4.93 | 4.67 | 34.2% |
| 21 | 6 | Incident | on | Pass | Pass | 3 / 4 | $0.0010653 | $0.000459880 | 4.66 | 6.52 | 90.2% |
| 22 | 6 | Account health | off | Miss | token_limit | 6 / 7 | $0.0059597 | $0.001372105 | 8.17 | 8.14 | 96.8% |
| 23 | 6 | Refund audit | on | Miss | Miss | 5 / 3 | $0.0045746 | $0.001248485 | 7.50 | 5.21 | 68.1% |
| 24 | 6 | PR triage | off | Pass | Pass | 3 / 4 | $0.0012622 | $0.000438115 | 3.47 | 5.35 | 92.9% |
