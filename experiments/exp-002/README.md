# EXP-002 · Single Agent with MCP vs Multi-Agent with A2A

[All experiments](../../README.md) · [EXP-001](../exp-001/README.md)

**Status** · Study design. This revision contains the comparison plan.

Does a team of agents answer multi-system questions more accurately than one agent with direct access to the same tools? How much time and how many tokens does delegation cost?

## Comparison

- **Direct MCP** · One agent can call all 32 tools on a Model Context Protocol server. It can batch independent calls and produces the final structured answer.
- **A2A + MCP** · A coordinator uses [Agent2Agent](https://a2a-protocol.org/latest/topics/a2a-and-mcp/) to delegate work to specialists for GitHub, Linear, Stripe, Slack and telemetry. Each specialist calls its own subset of the same MCP tools. The coordinator combines their findings.

EXP-001 dispatches calls to local handlers. For this study, expose those [handlers](../exp-001/src/lib/tools/handlers.ts) and [schemas](../exp-001/src/lib/tools/schemas.ts) through the same MCP server for both methods. Rerun the direct baseline. Keep the original results intact.

## Reuse the four questions

Use the [original questions](../exp-001/src/lib/scenarios/catalog.ts), [synthetic data](../exp-001/src/lib/data/dataset.ts) and [reference answers](../exp-001/src/lib/scenarios/ground-truth.ts).

| Scenario | Task |
| --- | --- |
| `q4-churn-refund-audit` | Identify refunded accounts with unresolved high-priority bugs and estimate the annual revenue at risk. |
| `pr-velocity-stale-triage` | Find open pull requests that fail CI and link to stale issues. |
| `incident-root-cause` | Trace an error spike to a production deployment and commit, then check the incident discussion. |
| `enterprise-health-scoring` | Rank the ten accounts at greatest risk using product usage, billing and support records. |

## Measurement plan

Use the same model, data, overall budget and scoring rules. Alternate which method runs first. Start with one pilot pair per question. Keep pilot measurements separate.

Compare each final answer with the [existing scorer](../exp-001/src/lib/engines/compare.ts). Report reference matches, elapsed time, total billed input and output across all agents, retries and failed runs. Check the order of the top ten separately because the existing scorer ignores array order.

The comparison measures the overall effect of delegation. The two setups also differ in task routing and context allocation, so the results cannot isolate the cost of the A2A transport.
