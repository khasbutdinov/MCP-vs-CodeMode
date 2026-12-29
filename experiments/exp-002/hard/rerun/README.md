# EXP-002 · Four harder questions after recovery fixes

**Both methods now produced four final answers. Direct MCP matched one reference. A2A + MCP matched none.** The first hard run had ended before the coordinator produced a single final answer. The score alone hid that difference.

[Interactive replay](replay.html) · [Timelines](report.html) · [Measurements](pairs.json) · [Summary](report.json) · [First hard run](../pilot/README.md)

## What this experiment tests

EXP-001 asked whether an agent could use less model context by writing code to orchestrate tools. EXP-002 asks whether a coordinator and domain specialists can solve a task more accurately or efficiently under the same total budget as a single agent. The model, the 32 tools and the synthetic source data are shared across methods. EXP-002 uses real MCP over local HTTP in both arms and adds A2A messages in the delegated arm. Code Mode is disabled.

| Study | Questions × repetitions | First method | Second method |
| --- | --- | --- | --- |
| [EXP-001](../../../exp-001/results.json) | 4 original × 2 | Classic 4/8 | Code Mode 6/8 |
| [EXP-002 original pilot](../../pilot/README.md) | 4 original × 1 | Direct MCP 2/4 | A2A + MCP 2/4 |
| [EXP-002 first hard pilot](../pilot/README.md) | 4 hard × 1 | Direct MCP 1/4 | A2A + MCP 0/4 |
| EXP-002 hard rerun | 4 hard × 1 | Direct MCP 1/4 | A2A + MCP 0/4 |

These are separate comparisons. The original pilot reused the questions and scoring from EXP-001. The harder suite changed the questions, reference fields and required sources. A direct cross-study ranking would mix different interventions, tasks, implementations and sample sizes.

## What went wrong

The original [Classic loop](../../../exp-001/src/lib/llm/live.ts) returned tool errors to the model. The first EXP-002 runner discarded the results of a batch when one call failed. Its scripted tests covered successful paths and did not simulate recovery from a rejected tool call. The original pilot had already shown that the team could exhaust its action budget. Fixing the format of specialist evidence left that risk unresolved.

Three changes were made before the rerun, on both sides where applicable.

1. Preserve successful tool calls and return a short, sanitized error to the calling agent. The model can correct its request on a normal metered turn. The runner never replays a paid request automatically.
2. Wait for outstanding output reservations to settle when they would shorten a concurrent reply. The first run cut Telemetry off at 1,212 tokens. In the rerun every model request received the full 4,800-token ceiling.
3. Reserve the last model turn for the final answer. Disable tools at the action limit or on the last available turn. Log incomplete delegations and rejected calls even when the top-level run finishes.

The two pilots used the same model snapshot, questions, reference data, score, AB/BA/AB/BA order and shared limits. Each arm had 20 model requests, 64 tool calls and delegations combined, 100,000 input tokens, 16,000 output tokens, up to four concurrent operations and 180 seconds. Waiting for reservations can reduce actual concurrency. The repairs change execution behavior, so the batches remain separate.

## Rerun results

| Question | Direct MCP | A2A + MCP |
| --- | --- | --- |
| Incident | Match, 14.464 s. The agent queried Slack this time. | Miss, 13.903 s. The deployment and issues matched. The customer and all three amounts differed. |
| Release | Miss, 12.258 s. Both queues and ARR differed. | Miss, 19.849 s. Both queues and ARR differed. |
| Coverage | Miss, 12.438 s. The zone breakdown and uncovered ARR differed. | Miss, 15.553 s. The Linear specialist continued after a rejected argument. Both fields differed. |
| Capacity | Miss, 11.555 s. All six fields differed. | Miss, 19.169 s. All six fields differed. |

| Measure | Direct MCP | A2A + MCP |
| --- | ---: | ---: |
| Final answers, first run → rerun | 3 → 4 | 0 → 4 |
| Exact matches, first run → rerun | 1 → 1 | 0 → 0 |
| Matches with calls to all expected systems, first run → rerun | 0 → 1 | 0 → 0 |
| Terminal errors, first run → rerun | 1 → 0 | 4 → 0 |
| Faster in a pair | 3/4 | 1/4 |
| Median run time | 12.348 s | 17.361 s |
| Model requests | 21 | 76 |
| MCP calls | 168 | 178 |
| A2A messages | 0 | 20 |
| Input tokens | 221,038 | 200,370 |
| Cached input tokens | 140,800 | 70,400 |
| Output tokens | 5,570 | 15,314 |
| Total tokens | 226,608 | 215,684 |
| Tokens per correct answer | 226,608 | Undefined |
| Estimated USD with cache hits | $0.095804 | $0.171671 |

The team used 4.8% fewer total tokens. Its output was longer and fewer input tokens were cached, so estimated spending was 79% higher. The coordinator made 10 requests, and its five specialists made 66. The direct agent used 21.

In three tasks the team used all 20 model turns and one delegation could not finish. In the remaining task the team reached 64 actions. The direct agent reached 64 actions on Capacity. This pilot tests delegation **under these limits**. It cannot isolate the cost of A2A transport or establish how an unconstrained team would perform. Only one of eight answers matched. The four questions provide too little evidence for an architecture ranking. Calling all expected systems is a separate diagnostic and does not establish that the answer used evidence correctly.

## Provenance and spending

December 27, 2026 · OpenAI `gpt-5.4-mini-2026-03-17` for all roles · seed `20261225`. The rerun logged eight attempts and 97 model requests. All had usage. No runs were excluded. Discovery took 39.354 ms for MCP and 5.486 ms for the five Agent Cards, outside the measured intervals.

| Run | Runner revision | OpenAI requests | Est. USD, no cache discount | Est. USD, recorded cache hits |
| --- | --- | ---: | ---: | ---: |
| First hard pilot | `2312aceebf5633f7b3f23366b469e6767cbe9221` | 70 | $0.273400 | $0.187691 |
| Hard rerun | `1c8b0cdc09376375b376fb92644905404299a37e` | 97 | $0.410034 | $0.267474 |
| Combined spending only | | 167 | $0.683434 | $0.455165 |

The two hard pilots shared a $2 allowance. Estimates use [GPT-5.4 mini list prices](https://developers.openai.com/api/docs/models/gpt-5.4-mini) of $0.75 per million input tokens, $0.075 per million cached input tokens and $4.50 per million output tokens. The provider invoice determines the actual charge. The initial hard pilot was saved in Git commit `eda13c40c9ea1bf98271beb9609578f73158128b` before the runner changed. No main study or further paid replication is included.
