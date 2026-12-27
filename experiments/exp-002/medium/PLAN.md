# EXP-002 · Medium pilot protocol

This protocol precedes the first paid medium request. We are looking for a workload on which delegating to specialists improves exact answers enough to justify the cost and elapsed time. "Medium" describes the intended workload. We have no measured difficulty estimate yet.

## Four tasks

Each domain has an independent reporting task and a decision that combines evidence. Both tasks in a domain share a scope, filters and three sources. The scripted control uses the same four MCP calls for both. Live agents choose their own tools and may take different routes.

| Task | Question | Evidence |
| --- | --- | --- |
| M1 · Release handoff | List failing PRs, stale platform issues and PRs mentioned by on-call separately. | GitHub, Linear, Slack |
| M2 · On-call gaps | Match each failing PR to a stale issue, check for an acknowledgment and name the owner of each gap. | GitHub, Linear, Slack |
| M3 · Renewal watchlists | List the accounts that pass each of three independent risk filters within a six-account portfolio. | Stripe, Linear, Telemetry |
| M4 · Manual review | Find accounts with exactly two of the same three signals and sum monthly recurring revenue once per customer. | Stripe, Linear, Telemetry |

A specialist may be able to filter a long record set before passing evidence to the coordinator. Our working prediction is that delegation will be most useful for independent watchlists and least useful when the coordinator must join record IDs from multiple sources. We will report both possibilities, including no gain. These tasks also differ in output format and arithmetic, so they cannot isolate the causal effect of a join or establish a universal threshold.

[Questions and rules](../src/medium.ts) · [Frozen references](references.json) · [HTTP control](../src/medium-demo.ts) · [Execution schedule](../src/report.ts)

## Conditions and stopping rule

- One agent with all 32 MCP tools versus a coordinator who can contact five domain specialists using A2A. Every model call uses `gpt-5.4-mini-2026-03-17`. Both methods use the same local HTTP tools and synthetic records frozen at seed `20261225`. Code Mode is off.
- Keep the previous 40-call pilot's limits. Each method gets 40 model requests, 64 total tools and delegations, 100,000 input tokens, 16,000 output tokens, 4,800 output tokens per response, four concurrent operations and 180 seconds. A team shares all limits. Each run starts with an empty history. No answers pass between tasks.
- Target four paired observations for each question, 16 pairs and 32 attempts in all. Execute four rounds in order 1234, 2143, 3412, 4321. At positions 1 and 4 Direct goes first. At positions 2 and 3 the team goes first. Each task appears once in each position and twice in each order. This order is fixed before capture.
- Use one $2 cap for the full batch. Before starting each pair, reserve its maximum at uncached rates ($0.294). Stop when the remaining allowance is smaller. Retain every completed attempt, including errors. Never rerun a miss. Flag missing usage or model mismatch and stop. Report any budget truncation and incomplete pair separately. Keep all earlier pilots separate.

## What counts as a payoff?

The primary outcome is a full structured match with the independent reference, using the original comparator. A wrong field or runtime error is a miss. Summaries and array order do not affect the match. Report pairs with two matches, Direct only, team only and neither, by task and overall. Inspect successful source coverage separately. Count all calls, input and output tokens, failures, median wall time, and API cost including failed runs.

- Compare uncached cost at fixed prices to reduce bias from prompt caching. Show cache-adjusted estimates separately. Use the same [model prices](https://developers.openai.com/api/docs/models/gpt-5.4-mini) as in the 40-call pilot.
- If the team produces more full matches, divide the additional API cost by the net gain in correct answers. This estimates the value per additional correct answer needed to cover API costs. Report the latency trade-off separately. No assumed business value or price for latency.
- If both methods have the same positive number of matches, claim an efficiency gain only when the team improves cost or median time without worsening the other. If neither answers correctly, cost per match is undefined. Fewer matches give no evidence of an accuracy benefit.
- Show results for each task and the prespecified groups M1 + M3 (independent) and M2 + M4 (joined). Four repeats measure consistency on these questions. The study has four distinct questions, two related domains, one model and one dataset. It cannot rank protocols in general.
