# EXP-004 · MCP with vs without Prompt Caching

Does prompt caching reduce the cost of completing an MCP task without losing correct answers?

**[Final result](v2/README.md) · `9147b30`.** With the Slack date filter fixed, Cache on cost $0.02474187 and Cache off cost $0.06103990. The saving was **59.5%**. On cost less in 23 of 24 pairs and finished faster in 10. On scored 14/24 and Off scored 12/24. The two extra passes came from the same refund calculation. The evidence supports lower cost on this workload. Speed and accuracy gains remain unproven.

[Final replay](v2/replay.html) · [Final answers](v2/answers.json) · [All 191 requests](v2/turns.csv) · [Final protocol](v2/PLAN.md) · [Control](v2/control/README.md) · [Verify](v2/check.mjs)

Run `node v2/check.mjs --check` from this directory with Node.js 22 or later to verify the final capture without API access. See [all measurement stages](../../history/README.md) for the full provenance.

## Original pilot and correction

**[Pilot audit](audit/README.md).** The On agent requested tools in 81 batches and Off in 60. This explains 104 vs 84 model turns after counting final answers. We found a Slack date filter bug in five pairs, including one missed answer. The original model decisions and scores remain available in the [pair ledger](audit/pairs.csv).

**Observed pilot.** With caching, estimated model cost fell 56.7% from $0.0554039 to $0.0240055. Each arm answered 12/24 correctly. Median task time increased from 4.20 s to 5.28 s. On was cheaper in 23 pairs and faster in eight. The agents took different paths, so this pilot cannot isolate how caching affects request latency or establish equal accuracy.

[Annotated replay](audit/replay.html) · [Paid report](pilot/README.md) · [Original replay](pilot/replay.html) · [Model answers](pilot/answers.json) · [All 188 requests](pilot/turns.csv) · [Full traces](pilot/study.json)

Run `node pilot/check.mjs` to verify the archived study offline with Node.js 22 or later. Run `node audit/check.mjs` to reconcile all 489 MCP actions with the 188 replies and recompute the results after excluding the affected pairs. After `npm ci`, `npm run report -- --pilot` creates an annotated replay at `build/pilot/index.html` from the unchanged archive.

[Study plan](PLAN.md) · [Policy and order](src/policy.ts) · [Request adapter](src/provider.ts) · [Measurements](src/study.ts) · [Tests](tests/experiment.test.ts)

Two direct agents take turns on the same four tasks with the same 32 MCP tools. Both use GPT-6 Luna on the Responses API. Cache off uses explicit mode without breakpoints. Cache on allows the provider to select reusable prefixes. The [OpenAI guide](https://developers.openai.com/api/docs/guides/prompt-caching) explains these controls. The experiment checks actual reads and writes on every response. Six rounds yield 24 pairs.

The primary comparison includes the full cost of each arm. A second calculation holds the On traffic fixed and removes the read discount and write premium. This separates changes in the amount of work from the direct effect of the cache prices.

## Offline control

[Recorded control](control/README.md) · [Interactive replay](control/replay.html) · [Attempt CSV](control/runs.csv) · [Scripted answers](control/answers.json)

From `experiments/exp-004` with Node.js 22 or later, run the following commands.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Open `build/index.html` directly. Choose a question, round and turn. Inspect the actual local tool arguments and record IDs, scripted messages, score details and request digests. The controller knows the tool routes and derives the answers from synthetic data. Its input estimates count a local serialization. It leaves provider usage, cost and elapsed model time blank. For a browser check with a local Chrome installation, run `npm run test:browser`. Neither the HTML nor the control can make an OpenAI request.

## Paid measurement

The [original protocol](PLAN.md) fixes the schedule, scoring, rates, limits and stop conditions. Future runs use v2 with [normalized Slack history bounds](src/history.ts). Both arms keep the original questions, catalog and scoring. Check model access, pricing and the approved budget before running. Use a clean checkout and a local credential. The runner reads `OPENAI_API_KEY` from the environment or an ignored `.env.local`. To reuse the earlier experiment's ignored file, explicitly append `--use-exp-002-key`.

```sh
npm run capture -- --confirm-paid --budget-usd=<approved-amount>
```

The runner checks the offline control before opening a new private capture directory. It refuses to overwrite `captures/v2` and leaves `captures/pilot` untouched. It saves each attempt to `captures/v2/study.json` before validating continuation. Unknown usage stops the batch. Preserve incomplete captures and the associated source revision for diagnosis.

Use `npm run report` to regenerate a complete v2 report without provider access. The output in `captures/v2/report` includes the standalone replay, `summary.json`, `runs.csv`, `turns.csv`, `answers.json` and `study.json`. Review model text and arguments before sharing. The [previous experiment](../exp-003/README.md) supplies the data and four quality measures.
