# EXP-002 · OpenAI pilot

**Both architectures matched 2 of 4 references. Direct MCP finished first and used fewer tokens in all four pairs.** We ran one pair per question. These observations describe this pilot. We have too few observations to estimate how often either method would win.

[Replay the recorded requests](replay.html) · [Inspect the timelines](report.html) · [Download the measurements](pairs.json) · [Summary data](report.json)

## One incident, two traces

Both methods identified the deployment and commit behind the December 18 spike and confirmed the Slack evidence.

- **Direct MCP** issued three calls in parallel, one each to Telemetry, Slack and GitHub. They took about 10 ms apiece. Two OpenAI requests accounted for most of the 2.747 seconds. The run used 6,215 tokens.
- **A2A + MCP** asked Telemetry first. It then contacted GitHub and Slack in parallel. The specialists made 4, 6 and 14 MCP calls respectively. The coordinator and specialists sent 15 OpenAI requests in total. The run took 15.771 seconds and used 22,797 tokens.

The agent and the specialists chose different queries and different amounts of work. The 13.024-second gap includes that work. It cannot isolate the cost of the A2A transport.

## Four paired observations

OpenAI · `gpt-5.4-mini-2026-03-17` · December 27, 2026 · Dataset seed `20261225` · Final pilot revision V3

| Scenario | Order | Direct MCP | Time | Tokens | A2A + MCP | Time | Tokens |
| --- | :---: | --- | ---: | ---: | --- | ---: | ---: |
| Q4 refunds | AB | Miss | 7.733 s | 37,031 | Tool limit | 19.774 s | 55,251 |
| PR checks | BA | Match | 3.850 s | 10,399 | Match | 6.627 s | 13,879 |
| Incident | AB | Match | 2.747 s | 6,215 | Match | 15.771 s | 22,797 |
| Account health | BA | Miss | 4.072 s | 35,067 | Miss | 19.553 s | 46,490 |

| Measure | A · Direct MCP | B · A2A + MCP |
| --- | ---: | ---: |
| Reference matches | 2/4 | 2/4 |
| Median wall time | 3.961 s | 17.662 s |
| Faster in pair | 4/4 | 0/4 |
| Fewer tokens in pair | 4/4 | 0/4 |
| Model requests | 12 | 51 |
| MCP tool calls | 45 | 150 |
| A2A messages | 0 | 13 |
| Input tokens | 86,595 | 120,090 |
| Cached input, included above | 70,144 | 38,784 |
| Output tokens | 2,117 | 18,327 |
| Total tokens | 88,712 | 138,417 |
| Median tokens per run | 22,733 | 34,643.5 |
| Tokens per correct answer, including misses | 44,356 | 69,208.5 |
| Runtime failures | 0 | 1 |
| Estimated USD at uncached rates | $0.07447 | $0.17254 |
| Estimated USD with reported cache hits | $0.02713 | $0.14636 |

Both matched twice. Neither matched twice. Each had zero exclusive matches. All eight attempts are included. No requests lacked usage. B’s median run time was 4.46 times A’s. Its total token count was 56% higher. A had more cached input, so the cost difference also reflects cache reuse.

### Where the two methods missed

- **Refunds.** A returned the expected Slack references. Its account records and `revenueAtRiskUsd` differed from the reference. B sent five messages and made 59 MCP calls. When it requested another action, the shared limit of 64 stopped the run before a final answer. B had no Slack diagnostic to score.
- **Account health.** Both returned a different `ranked` list. Both also failed the separate ordering check. The Stripe specialist made 48 calls to `stripe.list_invoices`. A called that tool once. The logs omit arguments, so we cannot tell how many calls repeated a query.

## What changed during debugging

Every revision ran all four questions against both methods. Each has its own eight attempts. The versions use different specialist instructions, so we report them separately. The current comparison includes V3 only.

| Revision | A matches | B matches | Model requests | Uncached estimate | B failures |
| --- | ---: | ---: | ---: | ---: | --- |
| [V1](v1.json) | 2/4 | 0/4 | 51 | $0.19119150 | Two invalid evidence payloads, one truncated reply |
| [V2](v2.json) | 2/4 | 0/4 | 52 | $0.19459800 | Three replies with different numbers of columns and values |
| [V3](pairs.json) | 2/4 | 2/4 | 63 | $0.24701175 | One shared action limit |

V1 asked specialists for evidence while also giving them the final answer format. V2 separated the two roles, added a strict evidence schema and raised the per-response ceiling from 3,500 to 4,800 tokens on both sides. The shared per-run budgets stayed fixed. V3 replaced positional columns with a source record ID and a list of named fields on each record. All three versions used the same questions, synthetic data, final answer requirements and original scorer.

Across the three pilot revisions, 166 OpenAI requests consumed 566,361 input and 46,229 output tokens. At [GPT-5.4 mini list prices](https://developers.openai.com/api/docs/models/gpt-5.4-mini), the uncached estimate is **$0.63280125** against a $1.20 allowance. We used $0.75 per million input tokens and $4.50 per million output tokens. V3 also recorded cache hits at $0.075 per million cached input tokens, bringing its estimate to **$0.17349**. V1 did not log cached input, so we cannot calculate a cache-adjusted total for all revisions. Only the provider statement can confirm the final charge.

## Measurement boundaries

The runner sent real requests to the OpenAI Chat Completions API. All business data came from the original synthetic dataset through a shared local MCP server. B used real A2A HTTP messages. No business accounts were connected. The model had no access to reference answers. Code Mode was disabled in both arms.

We ran each pair sequentially with fresh contexts. We measured elapsed time on a single clock and counted every model request by the coordinator and specialists. Parallel calls overlap. Initial MCP discovery took 33.511 ms and resolving the five Agent Cards took 4.839 ms. Both intervals were outside the timed runs.

The original scoring function compares the structured answer and ignores array order and free text. The Slack links and top-ten order are separate diagnostics. Each arm shared 100,000 input tokens, 16,000 output tokens, 20 model requests, 64 actions and 180 seconds across all participants. There were no automatic retries.

The [planned main study](../plan.json) would run 40 new pairs, ten per question with five in each order. A straight extrapolation of V3 is about **$2.47** at uncached prices. Usage and cache hits can change. No main runs have started. No pilot attempt enters the main results file.

See the [experiment guide](../README.md) for reproduction commands, tests and limits. Replaying the saved data uses no key and makes no paid requests.
