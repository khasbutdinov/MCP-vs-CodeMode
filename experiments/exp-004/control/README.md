# EXP-004 · Scripted control

At 15:49:59 UTC on December 28, 2026, revision `220bd185c249709a64afb262f1320567438b2017` ran the [frozen protocol](../PLAN.md) offline. All 48 attempts passed all four checks. The two policies used identical request content after removing the cache setting, identical local MCP actions and identical answers in all 24 pairs.

| Check | Cache off | Cache on |
| --- | ---: | ---: |
| Attempts passing all checks | 24/24 | 24/24 |
| Scripted turns | 48 | 48 |
| Executed MCP calls | 90 | 90 |
| Tool errors | 0 | 0 |
| OpenAI requests | 0 | 0 |

[Standalone replay](replay.html) · [Answers](answers.json) · [Study](study.json) · [Summary](summary.json) · [Attempts](runs.csv) · [Turns](turns.csv)

The controller issues known tool calls and calculates answers locally. No provider usage, cache activity, inference latency or paid benefit can be inferred from it. Unit tests separately inject synthetic usage and failures into the HTTP adapter. The data in this directory contains only the scripted control.
