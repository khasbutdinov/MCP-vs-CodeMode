# EXP-004 · Final results after the Slack fix

**Prompt caching cut the estimated model bill by 59.5% on this workload.** The cached agent cost less in 23 of 24 pairs. It answered 14 questions correctly, compared with 12 without caching. Both extra passes came from one repeated refund calculation. We saw no consistent speed advantage.

[Interactive replay](replay.html) · [Answers](answers.json) · [All attempts](runs.csv) · [All requests](turns.csv) · [Traces](study.json) · [Summary](summary.json) · [Diagnostics](diagnostics.json) · [Verification](check.mjs)

## The comparison

We ran the [frozen replication](PLAN.md) on December 28, 2026 from 20:22:23 to 20:26:43 UTC. Each of four tasks appeared six times with the same 32 MCP tools. GPT-6 Luna received matching initial requests within each pair after removing cache policy. Both arms could choose their own tools and generate their own answers. Each arm went first three times per task.

The [offline control](control/README.md) passed all 48 attempts before capture. Runner revision `d3ca1a6` used the corrected date filter from `a1f243f`. Result commit `9147b30` contains all model decisions, including the attempt that hit its limit. We kept the [original pilot](../pilot/README.md) and its [audit](../audit/README.md) separate.

| Across 24 attempts | Cache off | Cache on |
| --- | ---: | ---: |
| Correct answers | 12/24 | 14/24 |
| Completed answers | 23 | 24 |
| Model requests | 94 | 97 |
| Turns requesting tools | 71 | 73 |
| Turns requesting exactly one tool call | 37 | 40 |
| Executed MCP calls | 236 | 220 |
| MCP errors | 0 | 0 |
| Input tokens | 556,439 | 587,953 |
| Ordinary input | 556,439 | 291 |
| Cache writes | 0 | 116,910 |
| Cache reads | 0 | 470,752 |
| Output tokens | 10,792 | 10,783 |
| Requests with a cache read | 0/94 | 93/97 |
| Share of input read from cache | 0% | 80.1% |
| Estimated model cost | $0.06103990 | $0.02474187 |
| Median task time | 4.543 s | 4.627 s |
| Mean time per model request | 1.321 s | 1.379 s |

**The final batch met the preregistered decision rule.** Cache on recorded reads, had a lower estimated bill and returned at least as many correct answers. All 191 requests returned usage. The combined estimate was **$0.08578177** under a $1 cap. The conservative guard charged $0.1538365 against that cap. Estimates use recorded usage and [standard API rates](https://developers.openai.com/api/docs/pricing), including the 30-minute write premium. Actual invoiced charges may differ.

## Where the savings came from

The cached agent used 31,514 more input tokens. Repricing its exact input and output at ordinary rates gives $0.06418680. The read discount saved $0.04236768 and the write premium cost $0.00292275. This yields a **61.5% net discount on that fixed traffic**. Comparing the two independently executed workloads gives the observed **59.5% saving**, or $0.03629803.

| On requests | Requests with reads | Tokens read / input | Read share |
| --- | ---: | ---: | ---: |
| Opening requests, first round | 0/4 | 0 / 9,716 | 0.0% |
| Opening requests, rounds 2–6 | 20/20 | 48,520 / 48,580 | 99.9% |
| Follow-ups, all rounds | 73/73 | 422,232 / 529,657 | 79.7% |

Most reused tokens came from follow-ups within a task. The API counters cannot distinguish reuse of tool definitions from reuse of instructions, conversation history or earlier tool results. **Pair 7** was the one exception on cost. The cached agent made six requests and the other agent made three. Both missed the health ranking.

## What the agents got right

| Question, six repeats | Correct Off / On | Requests Off / On | Cost Off | Cost On | Saving | On faster |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Refund audit | 0 / 2 | 30 / 30 | $0.02395740 | $0.00843406 | 64.8% | 2/6 |
| PR triage | 6 / 6 | 18 / 18 | $0.00741780 | $0.00299767 | 59.6% | 2/6 |
| Incident | 6 / 6 | 23 / 22 | $0.00841290 | $0.00279111 | 66.8% | 3/6 |
| Account health | 0 / 0 | 23 / 27 | $0.02125180 | $0.01051903 | 50.5% | 3/6 |

| Quality measure | Cache off | Cache on |
| --- | ---: | ---: |
| Tool selection F1 | 99.4% | 100% |
| Data completeness | 100% | 100% |
| Calculation checks | 72.6% | 77.3% |
| Final answer | 50.0% | 58.3% |

Both agents passed 12 pairs and missed 10. Only On passed pairs **11 and 23**. In both, Off identified all four at-risk customers and listed the correct individual amounts. Those rows add up to $218,880. Off reported $214,080 and $217,200. On returned $218,880 both times. Two differences on the same question provide little evidence about a general effect on answer quality.

In **pair 1**, Off made 11 requests and 17 tool calls, consuming 90,990 input tokens. The next estimated prompt would have exceeded the 100,000-token allowance. We counted the absent answer as a miss. On also missed. On the 23 pairs with two final answers, savings were **55.4%**. In the 12 pairs both agents solved, savings were **63.4%**. These post-run subsets change the task mix.

The corrected Slack filter returned all four incident messages on each of three bounded history calls, in pairs 3 and 9. Both agents solved all six incident pairs. On the health task, all 12 responses counted 48 accounts but missed three or four members of the top ten. Retrieving every target record did not guarantee the right calculation.

## Timing and replication

| Measurement | Original pilot | Final run |
| --- | ---: | ---: |
| Requests Off / On | 84 / 104 | 94 / 97 |
| Correct Off / On | 12 / 12 | 12 / 14 |
| Estimated saving | 56.7% | 59.5% |
| Cheaper On | 23/24 | 23/24 |
| Faster On | 8/24 | 10/24 |
| Median of paired time differences, On minus Off | +345 ms | +342 ms |

The 20-request gap in the original pilot narrowed to three. In the final run, On made more requests in nine pairs, the same number in ten and fewer in five. Only two pairs had identical sequences of tool names, arguments and batch boundaries. The two arms' median task times differed by 84 ms. Taking the median of the 24 individual paired differences instead gives +342 ms.

Even for the 20 later opening requests, where all 20 On requests had a read, On was faster seven times. The median paired difference was +137 ms. Those openings generated 1,887 output tokens Off and 1,510 On. We measured client time through a complete response, including network time. We cannot isolate time to first token or infer that caching itself caused a latency change.

**Practical conclusion.** For this stable catalog and repeated workload, caching consistently reduced estimated cost. Track reads, write premiums and total turns together. For latency-sensitive deployments, measure first-token and completion time on the target workload. Four recurring tasks on one model provide limited evidence about other workloads, and the agents' paths varied between runs.

## Reproduce without additional API calls

From `experiments/exp-004` with Node.js 22 or later, run `node v2/check.mjs --check`. Omit `--check` to print the recomputed diagnostics. With the pinned dependencies installed, `npm test` replays the local MCP actions and verifies both studies against their respective fixture versions. Run `node tests/browser.mjs v2` with a local Chrome installation to test the interactive replay. The replay opens directly from disk.
