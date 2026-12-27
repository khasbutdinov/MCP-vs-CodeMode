# EXP-002 · When did delegation help?

**The team produced four extra correct answers on independent lists. It lost one on decisions that required combining records.** Direct MCP finished faster in 15 of 16 pairs. Whether the extra correct answers justified the wait depended on the task.

[Interactive replay](replay.html) · [Protocol frozen before capture](PLAN.md) · [Trace timelines](report.html) · [All measurements](pairs.json) · [Summary](report.json) · [Cost and paired outcomes](comparison.json)

[Run history](../../../EXPERIMENTS.md) · [LinkedIn draft](linkedin.md) · [Results graphic](linkedin.png)

## What changed

The original four questions gave both methods the same two matches. The first hard pilot exposed execution failures. Once those were repaired, raising the model call limit to 40 still yielded zero matches for either method in that batch. We kept the repaired runner and 40-call limit and designed four new questions.

Each domain has two questions with the same filters and three data sources. One asks for separate lists. The other requires combining records to make a decision. The term *medium* describes the intended scope. Difficulty was uneven in practice.

A single agent could use all 32 MCP tools. A coordinator could delegate to five specialists via A2A. Each specialist had only the MCP tools for its own system. All participants used OpenAI `gpt-5.4-mini-2026-03-17`. Requests to the model were real. The tools used synthetic records from EXP-001 over local HTTP. All four questions, controls and references were frozen at commit `faf5b52ebd62e8bc1dcd30c7e759c46bbf64edfa` before the first paid request.

## Paired results

Each task ran four times per method, twice in each order. The primary score requires a full structured match using the EXP-001 comparator. The last four columns partition each row's pairs.

| Task | Direct | Team | Both | Direct only | Team only | Neither |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| M1 · Release handoff | 0/4 | 2/4 | 0 | 0 | 2 | 2 |
| M2 · On-call gaps | 3/4 | 2/4 | 1 | 2 | 1 | 0 |
| M3 · Renewal watchlists | 0/4 | 2/4 | 0 | 0 | 2 | 2 |
| M4 · Manual review | 0/4 | 0/4 | 0 | 0 | 0 | 4 |
| **All four tasks** | **3/16** | **6/16** | **1** | **2** | **5** | **8** |

### What the mistakes reveal

- **Release handoff.** Direct missed the stale issue list on all four runs. The team got the complete answer twice, both times when it ran first. Both methods always matched the failing PR list.
- **On-call gaps.** Of the three failing PRs linked to stale issues, two had a matching acknowledgment. The remaining PR was 1860, linked to LIN-122 and assigned to mira.chen. One or both methods identified the full answer in every pair.
- **Renewal watchlists.** Direct missed the list of accounts that lost at least five seats on every run. The team matched all three lists twice. Both methods always matched the refund list.
- **Manual review.** The six-account portfolio included one account with three signals and one with only one. The other four accounted for $19,680 in monthly revenue. All eight answers missed the membership and revenue fields. In the first team run, Telemetry rejected six tool calls for invalid arguments. The team still produced a final answer. The other seven runs missed without recorded tool errors.

[View the answer key](references.json). The logs record which fields differed, counts of records and tool errors. They omit raw answers, messages and arguments. A successful call to a source can return zero records. These traces cannot show exactly what value the model chose or why. We retained every attempt.

## Cost of the extra correct answers

| Workload | Direct | Team | Median time, Direct → team | Extra list cost | Cost per net extra match | With observed cache |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Independent lists · M1 + M3 | 0/8 | 4/8 | 5.67 → 7.39 s | $0.02219 | $0.00555 | $0.01728 |
| Joined decisions · M2 + M4 | 3/8 | 2/8 | 5.96 → 12.54 s | $0.09512 | — | — |
| All tasks | 3/16 | 6/16 | 5.84 → 9.68 s | $0.11731 | $0.03910 | $0.06137 |

For independent lists the team cost $0.15089 at list rates versus $0.12870 for Direct. Divide the difference by the four additional matches. The resulting threshold is about half a cent per extra correct answer before valuing latency. With actual cache hits the threshold rises to about 1.7 cents. The team's median response took 1.72 seconds longer. For decisions that joined records, the team cost more, took longer and delivered one fewer correct answer.

| Across all 16 pairs | Direct MCP | A2A + MCP |
| --- | ---: | ---: |
| Final answers | 16/16 | 16/16 |
| Faster in pair | 15/16 | 1/16 |
| Fewer tokens in pair | 11/16 | 5/16 |
| Model requests | 53 | 173 |
| MCP calls | 253 | 406 |
| A2A delegations | 0 | 49 |
| Input tokens | 326,577 | 337,797 |
| Cached input tokens | 195,072 | 96,128 |
| Output tokens | 10,605 | 34,804 |
| Total tokens | 337,182 | 372,601 |
| Cost at uncached prices | $0.29266 | $0.40997 |
| Cost with observed cache | $0.16098 | $0.34508 |
| Cost per full match at uncached prices | $0.09755 | $0.06833 |
| Cost per full match with observed cache | $0.05366 | $0.05751 |

The coordinator made 33 requests and specialists made 140. All 226 requests reported usage. Every attempt reached each of its three expected systems and returned a final answer. None reached 40 model calls or 64 combined actions. The 32 attempts cost an estimated **$0.50606** with cache hits, or **$0.70262** at uncached rates against the $2 cap. The guard used the higher figure. The estimates use the [GPT-5.4 mini rates](https://developers.openai.com/api/docs/models/gpt-5.4-mini) of $0.75 per million uncached input tokens, $0.075 per million cached input tokens and $4.50 per million output tokens. The provider invoice may differ.

## How far the conclusion travels

There were four distinct questions in two domains. Repeats show variability on those questions. Each answer format is different, and the manual review also required arithmetic. The team won five pairs outright and lost two. Both methods missed eight pairs. The controller, evidence format, context separation, scheduling and transport all changed together. This pilot cannot isolate A2A protocol overhead or establish a universal complexity threshold.

The working hypothesis for a larger test is that separate filtering can benefit from delegation when each specialist can return a compact result. A useful follow-up would use fresh questions with matched output lengths, fresh datasets, an independent reference and a previously fixed comparison rule. No follow-up runs are included here.

## Reproduction and audit

- Open [the offline replay](replay.html) and choose a question, then **Run 1** through **Run 4**. **Compare all pairs** opens the paired outcomes, costs and every trace in capture order.
- From `experiments/exp-002`, run `npm ci`, `npm test` and `npm run build`. These offline measurements and local HTTP tests require no OpenAI calls. Open `build/medium.html` for the recorded pilot or `build/medium-demo.html` for the scripted control.
- The control used four MCP calls per method per task. All eight scripted answers matched. The first test exposed a presentation-order difference for mentioned PRs. The scripted list was sorted before the paid pilot. The scoring rule was unchanged.
- After capture, a test showed that reversing the symmetric schedule preserved its task and order labels. Validation now checks increasing timestamps as well. The stored paid measurements were unchanged.
- The separate paid command for a fresh, authorized batch is `npm run capture -- medium --confirm-paid --budget-usd=2.00`. It refuses to overwrite `captures/medium/`. The local command `npm run report -- medium` reads that directory and rebuilds the reports. No model requests are made by replay or reporting.
