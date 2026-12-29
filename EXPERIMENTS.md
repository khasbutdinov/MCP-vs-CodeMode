# Agent experiments · Run history

[Source review](experiments/exp-002/LITERATURE.md) · [EXP-002 findings in context](experiments/exp-002/COMPARISON.md)

[All 160 paired observations in CSV](EXPERIMENTS.csv) · [Stage and Git audit](history/README.md) · [EXP-001](experiments/exp-001/README.md) · [EXP-002](experiments/exp-002/README.md) · [EXP-003](experiments/exp-003/README.md) · [EXP-004](experiments/exp-004/README.md) · [Latest interactive replay](experiments/exp-004/v2/replay.html)

Fourteen recorded OpenAI batches across four studies as of December 28, 2026. Each pair contains two attempts on the same question. Earlier debugging runs, failed attempts and repeated questions stay visible. Different scoring rules, runners and question sets make an aggregate win rate misleading. Scripted controls are separate from paid observations.

## EXP-001 · Where should intermediate data be processed?

Classic gave the model direct tool access. Code Mode let it discover tools and run a program that processed intermediate records. The archived captures each contain eight pairs on the original four questions.

| Stage | Commit | Change | Observed result |
| --- | --- | --- | --- |
| [Untyped stubs](history/exp-001-untyped.json) | `06ab081` | Initial Code Mode discovery compared with Classic | The two answers agreed in 0/8 pairs under the early comparator. No independent correctness score. |
| [Typed stubs](history/exp-001-typed.json) | `972f1dd` | Return types added to the tool interfaces | Agreement remained 0/8 under the early comparator. The run still could not identify which answer was correct. |
| Independent scoring | `742ecd2` | Revised discovery and shared scenario specifications. Checked structured fields against the dataset. | Classic matched 4/8 and Code Mode 6/8. Both missed the refund audit twice. Code Mode alone passed the ranking task twice. |

[Final EXP-001 measurements](experiments/exp-001/results.json) moved into this directory at `1355bd2`. For earlier snapshots use `git show 06ab081:results.json` and `git show 972f1dd:results.json` in a checkout with history. The CSV preserves their per-pair metrics for offline readers. Agreement between two answers cannot establish correctness.

## EXP-002 · When does delegation justify its cost?

Direct MCP gives one agent 32 tools. A2A + MCP adds a coordinator and five specialists. Both use the same local MCP server, synthetic source records and OpenAI model snapshot. We score a complete structured match. A terminal error counts as a miss. Details of the original question set are in [the plan](experiments/exp-002/plan.json).

| Paid batch | Result commit | Direct | Team | Change and interpretation |
| --- | --- | ---: | ---: | --- |
| [Original V1](experiments/exp-002/pilot/v1.json) | `2aa8542` | 2/4 | 0/4 | Two invalid evidence payloads and a truncated specialist response exposed conflicting format requirements. |
| [Original V2](experiments/exp-002/pilot/v2.json) | `2aa8542` | 2/4 | 0/4 | Separate instructions and strict evidence schema. Three team runs failed when column and value counts differed. |
| [Original V3](experiments/exp-002/pilot/README.md) | `2aa8542` | 2/4 | 2/4 | Named fields per source ID. Both matched PR triage and incident tracing. Direct was faster and used fewer tokens in all four pairs. The team's refund run reached the action limit. |
| [Hard first run](experiments/exp-002/hard/pilot/README.md) | `eda13c4` | 1/4 | 0/4 | Four new tasks frozen at `2312ace`. Five terminal errors. The team never returned a final answer. |
| [Hard repaired](experiments/exp-002/hard/rerun/README.md) | `1f591b4` | 1/4 | 0/4 | Recovery, output reservations and a final answer turn changed at `1c8b0cd`. All eight attempts returned answers. Scores were unchanged. |
| [Hard 40](experiments/exp-002/hard/turns-40/README.md) | `a4fcee7` | 0/4 | 0/4 | `4557b70` doubled only the per-method model call allowance. No attempt reached 40. Two reached the separate 64-action cap. |
| [Medium](experiments/exp-002/medium/README.md) | `60715bc` | 3/16 | 6/16 | [Plan](experiments/exp-002/medium/PLAN.md) fixed at `faf5b52`. Four repeats per task, balanced order. The team gained four matches on independent lists and lost one on joined decisions. |

The original and hard batches each ran one pair per question per configuration. Medium repeated four distinct questions four times. The proposed 40-pair main study on the original questions is still outstanding. None of these pilots enters its results.

## EXP-003 · When does searching for tools pay off?

**Completed pilot · [Final finding](experiments/exp-003/README.md#final-finding).** Across two paid batches of 24 pairs each, Dynamic used fewer total tokens in both. Neither batch established a sustained gain in both tokens and median time at equal or better accuracy. The 64-tool threshold for token savings at comparable accuracy in the first batch did not hold in V2.

The [protocol](experiments/exp-003/PLAN.md) and runner at `8544164` keep one agent, identical task rules and a common MCP catalog. The [offline check](experiments/exp-003/control/README.md) at `7faf0e9` covers 24 scripted pairs and stays outside the paid CSV. At 32 tools the script estimated 18.8% fewer tokens with discovery. The live pilot recorded 4.6% more at that size.

**[Paid pilot](experiments/exp-003/pilot/README.md) · `4151371`.** We ran the four original questions once per arm at 12, 16, 24, 32, 64 and 96 tools. Static matched 12/24 and Dynamic matched 11/24. Both missed every refund audit and account health task. At 24 tools Dynamic missed the incident's Slack confirmation. The [replay](experiments/exp-003/pilot/replay.html) shows the search and the three channel history calls.

Dynamic first met the sustained token rule at 64 tools. It used 64.7% fewer tokens there and 47.2% fewer at 96, with two correct answers per arm at both sizes. The larger catalogs included APIs in unrelated domains. Static had a lower median time at every size and was faster in all 11 pairs with two correct answers. We observed no joint crossover.

All 182 requests returned usage. The [archive](experiments/exp-003/pilot/study.json) retains 39 recoverable MCP errors, all in Dynamic, and zero terminal errors. Estimated cost was $0.50340 with recorded cache hits and $0.72277 at full rates against the $2 guard. In the CSV, `pilot-12-tools` through `pilot-96-tools` identify the catalog sizes within one paid batch. A is Static, B is Dynamic and the pair number is the capture order. MCP counts exclude local discovery searches. The [attempt log](experiments/exp-003/pilot/runs.csv) lists those searches separately.

**[V2 paid rerun](experiments/exp-003/v2/README.md) · `0cb2485`.** The [scoring audit](experiments/exp-003/audit/README.md) led to fixes in the data and answer contract. The [protocol](experiments/exp-003/v2/PLAN.md) at `fd59718` retained the original questions, pair order, catalog sizes, model and limits. All 48 attempts in the [offline control](experiments/exp-003/v2/control/runs.csv) passed all four measures. The original and corrected match rules agreed on every new live attempt. The first pilot remains a separate observation.

Static matched 12/24 and Dynamic matched 10/24. Dynamic used 38.3% fewer tokens, with a median time of 6.95 s vs 6.68 s. At 64 and 96 tools Dynamic missed the incident identifier. No size met the sustained improvement rule. In six of the 12 refund answers, the risk rows summed to the correct $218,880 while the reported total was wrong. Four health attempts ended at a limit.

The [V2 replay](experiments/exp-003/v2/replay.html) and [traces](experiments/exp-003/v2/study.json) preserve all 196 assistant messages. The [answers](experiments/exp-003/v2/answers.json) include 44 final JSON objects and four last messages without a final answer. The [attempt CSV](experiments/exp-003/v2/runs.csv) reports tool selection, data completeness, calculation and final accuracy. Estimated cost was $0.51561 with cache hits and $0.82078 at full rates against a $2 cap. In the combined CSV, `v2-12-tools` through `v2-96-tools` identify this single new batch. The match columns use the corrected criteria.

## EXP-004 · Does prompt caching reduce the cost of MCP tasks?

**[Final replication](experiments/exp-004/v2/README.md) · `9147b30`.** The [plan and control](experiments/exp-004/v2/PLAN.md) at `d3ca1a6` retained the original schedule and corrected the Slack date filter. All 48 attempts ran. Off matched 12/24 for $0.06103990. On matched 14/24 for $0.02474187. The saving was **59.5%** and the combined estimate was $0.08578177. The two extra matches came from the refund audit. Both arms passed all incident and PR pairs. Both missed all health rankings.

On read 80.1% of input tokens from cache and made 97 requests to Off's 94. On cost less in 23 pairs, finished faster in 10 and had a median paired time change of +342 ms. The cost saving held at 55.4% after excluding the one pair with an Off token limit. Lower cost replicated across the two batches. A speed or accuracy benefit remains uncertain. [Replay](experiments/exp-004/v2/replay.html) · [Answers](experiments/exp-004/v2/answers.json) · [Usage](experiments/exp-004/v2/turns.csv) · [Diagnostics](experiments/exp-004/v2/diagnostics.json)

The [plan](experiments/exp-004/PLAN.md) at `220bd18` compares implicit caching against explicit mode without breakpoints. Both arms use the same four questions and 32 MCP tools. The [offline control](experiments/exp-004/control/README.md) checked 24 pairs and 180 local tool calls. Scripted observations are excluded from the paid CSV.

**[Completed paid pilot](experiments/exp-004/pilot/README.md) · `2fb0aaf`.** Across six rounds on GPT-6 Luna, both arms matched 12/24 references. Estimated cost fell from $0.0554039 with caching off to $0.0240055 with caching on, a 56.7% saving. The median rose from 4.20 s to 5.28 s. On was cheaper in 23 pairs and faster in eight. The combined estimate was $0.0794094 against a $1 cap. One On attempt hit the token allowance.

Off returned zero reads and writes on 84 requests. On read 528,080 input tokens from cache (83.5%) and wrote 103,916 across 104 requests. Pricing those same On requests at ordinary rates gives a separate 65.2% saving. [Inspect the replay](experiments/exp-004/pilot/replay.html) or [check the bill](experiments/exp-004/pilot/check.mjs). In the combined CSV, A means Off and B means On. Input includes all reads and writes. Use the [per-request ledger](experiments/exp-004/pilot/turns.csv) to price writes separately.

**[EXP-004 request audit](experiments/exp-004/audit/README.md).** On requested 243 MCP calls in 81 batches. Off requested 246 in 60 batches. Adding 23 and 24 final answers accounts for every model turn. A Slack history filter hid evidence in nine calls across five pairs, including the On miss in pair 9. Excluding all five pairs leaves 214 MCP calls per arm, 66 Off requests and 82 On requests. On cost 55.6% less in that subset. The original pilot measures complete runs and cannot isolate cache latency. EXP-004 v2 normalizes dates before MCP dispatch. The [audit ledger](experiments/exp-004/audit/pairs.csv) and tests use the frozen pilot, with no new paid observations.

## Reading the archive

Open [Original](experiments/exp-002/pilot/replay.html), [Hard first](experiments/exp-002/hard/pilot/replay.html), [Hard repaired](experiments/exp-002/hard/rerun/replay.html), [Hard 40](experiments/exp-002/hard/turns-40/replay.html) or [Medium](experiments/exp-002/medium/replay.html) as a local HTML file. Replays do not make paid requests. The [original pilot notes](experiments/exp-002/pilot/README.md) explain why V1 and V2 are diagnostics.

Each CSV row identifies a batch, result commit and pair. `start_utc` is the saved capture timestamp. `AB` means A went first. A blank means unrecorded or inapplicable. In the first two EXP-001 batches, only `agreement` is available for scoring. For EXP-002, `a_match` and `b_match` compare with the reference. Model request counts include every specialist. An empty differing-fields cell can accompany a failed attempt. Check the match and terminal error columns together. The CSV omits messages, credentials, tool arguments and raw model answers.

For each future batch, freeze the question, reference, comparison rule, run order and cap before spending money. Record all attempted runs and changes to the runner. Add the measurement commit, limits, observed outcome, interpretation and limitations to this history. Preserve earlier results when fixing a bug.
