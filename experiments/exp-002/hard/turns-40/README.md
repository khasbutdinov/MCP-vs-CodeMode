# EXP-002 · What changed when we doubled the model call limit?

**Neither method solved a hard task in this pilot.** A2A + MCP used more than 20 model calls on three of four tasks. It still scored 0/4. Direct MCP went from 1/4 to 0/4. It never needed more than 13 calls in the new run.

[Interactive replay](replay.html) · [Timelines](report.html) · [Measurements](pairs.json) · [Summary](report.json) · [20-call baseline](../rerun/README.md)

## Why repeat these four tasks?

At the 20-call limit, the coordinator had to give a final answer with tools disabled on all four tasks. Three runs reached the model call limit and the other reached the action limit. We doubled the number of model calls available to each method to see whether the team could use the extra requests to improve its answers.

We repeated the [same tasks](../../src/hard.ts) with the [same references](../references.json), scoring rules, model snapshot, prompts, synthetic records, 32 MCP tools and AB, BA, AB, BA order. A denotes Direct MCP and B denotes A2A + MCP. The coordinator and five specialists shared one allowance. All participants used `gpt-5.4-mini-2026-03-17` through the OpenAI API. MCP and A2A ran over local HTTP.

The [20-call baseline](../rerun/pairs.json) already included tool error recovery and a reserved final turn. Its recording is pinned at `1f591b4`. The 40-call runner is pinned at `4557b70`. Both allowed 64 MCP calls and delegations combined, 100,000 input tokens, 16,000 output tokens, 4,800 tokens per response, four concurrent operations, 180 seconds and one attempt per method per task. The new batch had a separate $2 spending limit.

## Results

Each row covers four tasks. Times are medians across all attempts. Calls, tokens and estimated costs are totals.

| Method | Call limit | Matches | Answers | Model calls | MCP calls | Delegations | Median time | Tokens | Est. USD with cache |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct MCP | 20 | 1/4 | 4/4 | 21 | 168 | 0 | 12.35 s | 226,608 | $0.0958 |
| Direct MCP | 40 | 0/4 | 4/4 | 31 | 148 | 0 | 13.89 s | 255,674 | $0.0976 |
| A2A + MCP | 20 | 0/4 | 4/4 | 76 | 178 | 20 | 17.36 s | 215,684 | $0.1717 |
| A2A + MCP | 40 | 0/4 | 4/4 | 112 | 180 | 30 | 30.12 s | 305,158 | $0.2436 |

Direct MCP finished faster and used fewer tokens in all four new pairs. The coordinator made 13 requests and the specialists made 99. All eight new runs produced a final answer. The traces contain no model, MCP or delegation errors. The scorer requires every structured field to match. A single wrong field counts as a miss.

## Where the runs stopped

The two call columns show model requests in the baseline and the new pilot. The observations refer to the new pilot.

| Task | Direct MCP | A2A + MCP | What the trace and score show |
| --- | ---: | ---: | --- |
| Incident | 6 → 13 | 20 → 32 | Direct missed the rollback deployment and incident issue. The team missed the customer ID and the same three financial amounts as before. |
| Release | 6 → 5 | 20 → 27 | The team matched the unacknowledged queue this time. Both methods missed the review queue and its ARR. Direct also missed the unacknowledged queue. |
| Coverage | 4 → 6 | 16 → 33 | Both missed the zone breakdown and uncovered ARR. The team reached 64 actions with 56 MCP calls and eight delegations. |
| Capacity | 5 → 7 | 20 → 20 | Direct reached 64 MCP calls. The team stopped after 46 actions without contacting Telemetry, the source for seat loss. Both missed the eligible count and both plans. |

No run reached 40 model calls. Only the team on Coverage and Direct on Capacity received the final prompt with tools disabled. The other six runs returned answers with calls still available. Raising the limit removed the earlier model constraint in this sample. It did not produce a correct answer. One observation per task and method cannot establish the effect of the limit on accuracy. Direct's different Incident result illustrates the variation even when both ceilings exceed actual usage.

## Cost and verification

The new batch made 143 OpenAI requests with 536,428 input tokens, including 253,184 cached tokens, and 24,404 output tokens. The estimate is **$0.34124** with reported cache hits and **$0.51214** at uncached rates. The spending guard and JSON summary use the latter. These figures use the [GPT-5.4 mini price schedule](https://developers.openai.com/api/docs/models/gpt-5.4-mini) and may differ from the provider invoice.

All eight attempts are included. The replay shows the model calls, MCP calls, delegations and fields that differed. Select **Metrics** for the side-by-side comparison. The logs omit model messages, raw answers and tool arguments. They identify missing sources and differing fields but cannot establish why the model made each mistake.

Run `npm test` to check the archived measurements and `npm run build` to rebuild the offline replay. Neither command sends paid requests. The [capture instructions](../README.md) describe the separate paid run.
