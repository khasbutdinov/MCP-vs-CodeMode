# EXP-002 · Single Agent with MCP vs Multi-Agent with A2A

[What protocol authors recommend](LITERATURE.md) · [How our measurements compare](COMPARISON.md)

[Run history](../../EXPERIMENTS.md) · [Medium pilot results](medium/README.md) · [Replay all 16 pairs](medium/replay.html) · [Protocol](medium/PLAN.md)

**The team matched 6 of 16 answers and Direct matched 3 of 16 on the medium tasks.** The difference came from collecting independent lists. On decisions that combined records, Direct matched three answers and the team matched two. Each task ran four times. Open the [local replay](http://127.0.0.1:3202/medium) or the [scripted control](http://127.0.0.1:3202/medium/demo).

[20 vs 40 model calls on the same hard tasks](hard/turns-40/README.md) · [Replay the 40-call pilot](hard/turns-40/replay.html) · [20-call baseline and comparison with EXP-001](hard/rerun/README.md) · [First hard run](hard/pilot/README.md)

[All experiments](../../README.md) · [EXP-001](../exp-001/README.md) · [Original plan](plan.json) · [OpenAI pilot](pilot/README.md) · [Interactive replay](pilot/replay.html) · [Measured calls](pilot/pairs.json)

Both methods matched 2 of 4 references in the final pilot on the original questions. Direct MCP finished first and used fewer tokens in every pair. We ran each question once per method on that configuration. The proposed 40-pair study on the original questions has yet to run.

The [hard tasks](hard/README.md) use four new questions on the same records. Open [Hard tasks](http://127.0.0.1:3202/hard) on the local server or use `build/hard.html` for an offline scripted control. The original pilot remains in `pilot/` and in commit `2aa8542df50d35ad364262e3e8034cffcac9d3f2`.

## Follow one question

Both methods identified the deployment and commit behind the December 18 incident and confirmed the Slack evidence.

| Path | Measured calls | Model requests | Tokens | Elapsed time |
| --- | --- | ---: | ---: | ---: |
| A · Direct MCP | The agent queried Telemetry, Slack and GitHub in parallel through MCP. | 2 | 6,215 | 2.747 s |
| B · A2A + MCP | The coordinator contacted Telemetry first, then GitHub and Slack in parallel. The three specialists made 24 MCP calls. | 15 | 22,797 | 15.771 s |

The [pilot report](pilot/README.md) describes the other three tasks, two earlier debugging runs and the limits of this comparison. The [timeline view](pilot/report.html) includes calls by each participant. Open [pilot/replay.html](pilot/replay.html) in a browser to explore both recorded paths offline.

## Run without a key

Use Node.js 22 or newer and npm. Keep both experiment directories together. Only EXP-002 needs its dependencies installed for these commands.

```sh
cd experiments/exp-002
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run dev
```

- The [home page](http://127.0.0.1:3202/) replays the four recorded pilot pairs. Choose a scenario, play the sequence and select a node or call. **Checks** shows which fields differed. **All scenarios** compares time, calls, usage and matches. **Download JSON** saves the displayed data.
- The [scripted demo](http://127.0.0.1:3202/demo) uses the same HTTP services with a deterministic driver. **Run again** executes a fresh scripted pair. This checks routing, permissions, joins and scoring. These timings measure local operations only.
- The build produces `build/pilot.html` from [pilot/pairs.json](pilot/pairs.json) and `build/index.html` from [demo.json](demo.json). Open either file offline. The diagrams group calls by stage. The timelines show measured intervals on a common scale. All code, fonts and data are embedded.
- `npm run demo` refreshes the scripted data. Rebuild to include new timings. Run `npm run test:browser` with Google Chrome installed to check both standalone pages. With the local server running, use `node tests/browser.mjs pilot http://127.0.0.1:3202/` and `node tests/browser.mjs http://127.0.0.1:3202/demo` to check both routes.
- Installation uses the npm registry. After installation these tests and the demo use local files and loopback HTTP. The web server exposes no paid route. Tests inject responses into the model adapter and reconcile all three recorded batches offline.

## What stays fixed

The baseline is commit [1355bd24f87efcb41bdb584ff4ee8aa6414aa25f](https://github.com/khasbutdinov/agent-experiments/tree/1355bd24f87efcb41bdb584ff4ee8aa6414aa25f/experiments/exp-001). EXP-002 imports the original [catalog](../exp-001/src/lib/scenarios/catalog.ts), [seeded dataset](../exp-001/src/lib/data/dataset.ts), [guidance](../exp-001/src/lib/scenarios/guidance.ts), [registry](../exp-001/src/lib/tools/registry.ts), [reference projection](../exp-001/src/lib/scenarios/ground-truth.ts) and [scorer](../exp-001/src/lib/engines/compare.ts). The seed is `20261225`. The frozen clock is 2026-12-25 23:59:59.999 UTC. EXP-001 keeps its original dependencies, Code Mode and historical results.

| Original scenario | Check |
| --- | --- |
| `q4-churn-refund-audit` | Count distinct Q4 refund recipients. Join open P1/P2 issues by slug. Sum 12 times MRR for at-risk recipients. |
| `pr-velocity-stale-triage` | Join open PRs with a failing check to Linear issues updated before the frozen cutoff. |
| `incident-root-cause` | Match the highest-count error group to its service’s latest preceding production deploy and check Slack. |
| `enterprise-health-scoring` | Score every account using the original usage, billing and ticket rules. Return ten rows. |

Startup verifies all four questions, source coverage and tool partitions against `plan.json`. The original `systems` list is used for coverage checks only. Model inputs contain the question, role and answer rules, visible tools or skills, and evidence from that context. The specialist receives its assignment in the A2A message. No reference answer, scenario ID, full dataset or preselected route is sent to a model. Code Mode is unavailable in EXP-002.

## What changes

[Network implementation](src/network.ts) · [Shared runner](src/run.ts) · [Local driver](src/demo.ts) · [Model adapter](src/live.ts)

- **A** can choose among all 32 discovered tools and issue independent calls in parallel. Every measured tool request goes through the shared server.
- **B** can select any of five discovered specialists. The coordinator has no MCP tool. Specialists can only call tools in their own namespace. The runtime enforces the same partition it advertises. GitHub, Linear and Stripe each have seven tools, Slack has five and Telemetry has six. Agents exchange structured message parts containing assignments and facts with record IDs. In the paid pilot each specialist returns a list of named fields for each source ID. The coordinator alone produces the final answer for B.
- Both use [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) with protocol `2025-11-25` and [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) `1.32.3`. B also uses [A2A 1.0](https://a2a-protocol.org/v1.0.0/specification/) JSON-RPC `SendMessage` and [@a2a-js/sdk](https://github.com/a2aproject/a2a-js) `1.3.0`. Versions are pinned in [package-lock.json](package-lock.json). Both transports use real HTTP sockets in one local process. Tests compare each of 32 calls with its original handler and check the received RPC methods, protocol versions and statuses.

## Scoring and accounting

The [primary check](src/score.ts) calls `matchesGroundTruth` unchanged. It scores the original structured projection, ignores free-text summaries and treats arrays as unordered. Two diagnostics stay separate. For the top ten we compare positions with the reference sorted by descending score and then descending MRR. For refunds both methods receive the same request for `accounts[].slackThreads[]`. Each reference must match the account, channel and exact thread timestamp in the synthetic data. These fields have no effect on the primary score.

A fresh context starts for each method. Both use the same pinned OpenAI model, including every specialist. Each arm has one shared budget.

| Limit per arm | Value |
| --- | ---: |
| Input / output tokens | 100,000 / 16,000 |
| Output tokens per model request | 4,800 |
| Model turns / total tool and delegation calls | 20 / 64 by default, 40 / 64 in the medium pilot and hard pilot with `--turns=40` |
| Concurrent model or MCP operations | 4 across the team |
| Concurrent outstanding delegation messages | 4 across the team |
| Wall time / attempts | 180 seconds / 1 |
| Automatic retries | 0 |

The runner reserves estimated input plus a margin and the requested output allowance before each concurrent turn. It records only provider-reported input and output, including repeated context and all specialists. Tokenization is a preflight estimate. A provider-reported overrun stops the batch. The elapsed time uses one monotonic clock from receiving the question through the final JSON. Parallel branches overlap. Discovery and offline scoring are excluded.

Invalid JSON, timeouts, rejected actions and other failures count as misses. The [report](src/report.ts) groups pairs into both correct, A only, B only and neither. It reports medians, wins, calls, failures and all tokens divided by correct answers. Zero correct answers or incomplete billing makes tokens per match undefined. A tie gives neither method a win. The four prompts are fixed. Repeats measure stability. Delegation changes routing and context allocation as well as transport, so this design cannot isolate the cost of A2A alone.

## Budget and gated capture

The three versions of the pilot used 166 OpenAI requests. Their combined [uncached estimate](pilot/README.md) was $0.6328 within a $1.20 allowance. The final four pairs alone cost an estimated $0.2470 at uncached rates, or $0.1735 with the reported cache hits. These estimates use [OpenAI’s GPT-5.4 mini prices](https://developers.openai.com/api/docs/models/gpt-5.4-mini).

At the configured limits the uncached allocation is $0.147 per arm and $1.176 for eight arms. The local preflight cannot guarantee a provider invoice. The following commands are for new paid captures in a clean working directory. They do not overwrite prior captures. The archived pilot under `pilot/` stays separate from new local runs in `captures/`.

Only after explicit approval, supply `OPENAI_API_KEY` in the ignored `experiments/exp-002/.env.local` file or through the process environment. The capture CLI reads the local setting first, after the budget checks. Keep the key out of shell history, the browser, logs and version control. The following commands require explicit flags and do not read other projects’ settings.

```sh
# Paid pilot only, once approved
npm run capture -- pilot --confirm-paid --budget-usd=1.20
npm run report -- pilot

# Separate approval and a reviewed pilot are required before this stage
npm run capture -- main --confirm-paid --budget-usd="$APPROVED_MAIN_USD"
npm run report -- main
npm run export
```

The pilot has one pair per question. The main series has ten per question, with five AB and five BA orders shuffled independently per question. Each pair runs sequentially in its recorded order. The runner records the schedule before the first model request. It reserves room for a full pair before starting it and refuses to overwrite an existing capture.

In `captures/pilot/` and `captures/main/`, `attempts.jsonl` records each completed arm before the next starts. `pairs.json` and `report.json` contain complete pairs. The report command also writes a local `report.html` with expandable timelines, model calls and usage per participant. A complete pilot also produces `replay.html` without making further requests. `incidents.jsonl` records failures and missing measurements. Missing usage stops capture for review. Check the affected attempt against provider records, preserve the incident and never substitute zeros or silently replay a request. The report lists unfinished attempts separately. Raw model responses, prompts, tool arguments and credentials stay out of the logs.

## Site export

Only a complete, reconciled 40-pair main capture can produce `experiments/exp-002/results.json`. The [paired-v1 exporter](src/report.ts) writes provider, model and runs with unique UTC millisecond stamps. Each method contains only billed input, billed output, elapsed milliseconds and the primary match. It preserves measured failures. The pilot, demo and debug logs are excluded. No publishable result file exists yet.

A local compatibility check against the ai-in-og validator accepted 40 in-memory schema fixtures. The inspected [importer](https://github.com/khasbutdinov/ai-in-og/blob/main/scripts/import-experiment.mjs) and [source links](https://github.com/khasbutdinov/ai-in-og/blob/main/assets/scripts/experiments.js) still pointed to root-level `results.json`. Before publishing, support the experiment subdirectory while preserving old root-level revisions, then pin the full commit containing the measured results. Keep the data in the experiment directory.
