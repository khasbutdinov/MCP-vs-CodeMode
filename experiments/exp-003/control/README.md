# EXP-003 · Offline check

[Open the replay](replay.html) · [48 attempts](runs.csv) · [Full trace](study.json) · [Summary](summary.json) · [Protocol](../PLAN.md)

The [subsequent paid pilot](../pilot/README.md) records the model's actual searches and provider usage. This page preserves the earlier offline estimates.

Recorded at 2026-12-28 01:34 UTC from `85441648c25aa5ec43c52e7886f4ff75353e5c12`. The runner made zero provider requests. Each of the 24 pairs used the same data calls on both sides. All 48 scripted answers passed the EXP-001 checker.

The script knows the route for each question. The counts below estimate the size of serialized requests and replies, including all discovery turns. Only a live run can tell us how a model searches, which questions it answers correctly and how long it takes.

| Available tools | Static estimate | Dynamic estimate | Reduction | Static turns | Dynamic turns | Searches |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 38,334 | 34,762 | 9.3% | 8 | 12 | 4 |
| 16 | 41,630 | 37,685 | 9.5% | 8 | 13 | 5 |
| 24 | 46,070 | 41,288 | 10.4% | 8 | 14 | 8 |
| 32 | 50,998 | 41,426 | 18.8% | 8 | 14 | 8 |
| 64 | 71,606 | 41,426 | 42.1% | 8 | 14 | 8 |
| 96 | 91,974 | 41,374 | 55.0% | 8 | 14 | 8 |

## Why look at individual calls?

At 32 tools, one question reversed the overall pattern.

| Question | Static estimate | Dynamic estimate | Dynamic searches |
| --- | ---: | ---: | ---: |
| Refund audit | 16,097 | 14,580 | 2 |
| PR triage | 8,851 | 4,800 | 1 |
| Incident correlation | 8,102 | 3,978 | 1 |
| Account health | 17,948 | 18,068 | 4 |

The first account health search returned six names, covering only two of the five planned data tools. Three narrower searches ran on the next turn. That left 18 schemas visible, including search. The extra history and turns outweighed the smaller schema set by 120 estimated tokens. Open the replay at 32 tools to inspect the sequence.

The 64- and 96-tool catalogs add APIs in other domains. These change the static payload much more than the search results. The observed percentages depend on that mix and on the scripted queries. The local timings in the files reflect only the controller and local MCP work. The live thresholds remain unset.
