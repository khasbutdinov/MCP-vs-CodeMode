# EXP-002 · First hard pilot

**This pilot exposed an execution problem.** Direct MCP returned three final answers and matched one reference. A2A + MCP returned zero final answers. The results measure the reliability of this implementation within its limits. We cannot compare the quality of two completed answers on any task.

[Replay](replay.html) · [Timelines](report.html) · [Measurements](pairs.json) · [Summary](report.json)

The runner used Git revision `2312aceebf5633f7b3f23366b469e6767cbe9221` on December 27, 2026. All participants used `gpt-5.4-mini-2026-03-17`. Each question ran once per method, in AB, BA, AB and BA order. The business data was synthetic. There were eight attempts, no exclusions and no missing usage records.

| Task | Direct MCP | A2A + MCP |
| --- | --- | --- |
| Incident | Matched every scored field in 7.931 s, without querying Slack for the required rollback verification | Hit the shared 20-request ceiling in 13.634 s |
| Release | Missed the waiting queue and ARR in 8.813 s | Telemetry output was cut off at 1,212 tokens in a run lasting 9.913 s |
| Coverage | `slack.list_users` failed at 1.272 s | `linear.list_labels` failed in an 8.150 s run |
| Capacity | Missed all six top-level fields in 18.652 s | `linear.list_labels` failed in a 22.529 s run |

| Measure | Direct MCP | A2A + MCP |
| --- | ---: | ---: |
| Final answers | 3/4 | 0/4 |
| Reference matches | 1/4 | 0/4 |
| Matches with successful calls to every expected system | 0/4 | 0/4 |
| Model requests | 16 | 54 |
| MCP calls | 119 | 96 |
| A2A messages | 0 | 19 |
| Input tokens | 127,799 | 121,462 |
| Cached input tokens | 83,200 | 43,776 |
| Output tokens | 4,016 | 15,196 |
| Total tokens | 131,815 | 136,658 |
| Median time until success or failure | 8.372 s | 11.774 s |
| Estimated USD with reported cache hits | $0.05776 | $0.12993 |

Both methods stopped on the first tool error. Valid requests to the two tools succeeded in a local check. Synthetic requests with an invalid query type or an unsupported limit produced the same error code. The capture omitted arguments, so it cannot show which arguments the model sent. Concurrent requests also reserved almost all available output, reducing one worker's effective limit even though the completed calls used much less.

The predeclared score compares structured answers. The additional coverage check helps identify missing evidence. It does not change the original score. A successful call alone does not prove the requested verification took place. Early exits make latency and token counts unsuitable as measures of the cost of a successful solution.

All 70 OpenAI requests are included. The estimated cost was $0.273400 without cache discounts and $0.187691 with recorded cache hits at [GPT-5.4 mini rates](https://developers.openai.com/api/docs/models/gpt-5.4-mini). These estimates are separate from the provider invoice. All later runs belong in a separate comparison.
