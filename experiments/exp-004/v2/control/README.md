# EXP-004 v2 · Preflight control

On December 28, 2026 at 20:21:19 UTC, revision `a1f243f4da4747365d124867ddb86785091c9f23` completed the [final schedule](../PLAN.md) offline. The [suite](../../tests/audit.test.ts) also checked all 489 historical actions, nine corrected Slack histories and both policy settings on every saved response sequence. All 15 tests passed.

| Check | Cache off | Cache on |
| --- | ---: | ---: |
| All four metrics passed | 24/24 | 24/24 |
| Scripted turns | 48 | 48 |
| Executed MCP calls | 90 | 90 |
| Tool errors | 0 | 0 |
| OpenAI requests | 0 | 0 |

The control verifies the harness and the answer contract. Cost, cache behavior and model performance require live observations. This directory is excluded from the paid ledger.

[Replay](replay.html) · [Answers](answers.json) · [Study](study.json) · [Summary](summary.json) · [Attempts](runs.csv) · [Turns](turns.csv)
