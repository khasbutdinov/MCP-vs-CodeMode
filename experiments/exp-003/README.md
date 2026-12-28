# EXP-003 · Static vs Dynamic Tool Discovery

At what catalog size does an agent benefit from finding tools on demand? Both arms solve the same four questions with the same MCP tools. Static receives the entire catalog on every tool-enabled turn. Dynamic starts with one search function and keeps the schemas it finds.

[Paid pilot](pilot/README.md) · [Live results replay](pilot/replay.html) · [Study plan](PLAN.md) · [Scripted control](control/README.md) · [Control replay](control/replay.html)

## Paid pilot

The [scoring audit](audit/README.md) independently checks the two questions both methods missed and compares the earlier EXP-001 and EXP-002 runs. Use `npm run audit:scores` to reproduce the offline checks.

Dynamic used fewer tokens at 64 and 96 tools with the same two correct answers out of four. Static had a lower median completion time at every tested size. Across all 24 pairs, Static matched 12 references and Dynamic matched 11. The [report](pilot/README.md) covers the individual questions, 39 recoverable MCP errors, the cache adjustment and the limits of the comparison.

Open [the pilot replay](pilot/replay.html) directly or run `node pilot/check.mjs` for an offline audit of the saved measurements. The original [questions and rules](../exp-001/src/lib/scenarios/), [catalog and search](src/catalog.ts) and [run order and decision rule](src/study.ts) are available in the repository.

## Run the free control

Use a checkout of this repository with Node.js 22 or newer. Run from `experiments/exp-003`. Only this directory needs dependencies.

```sh
npm ci
npm run build
```

Open `build/index.html` directly, or use `npm run dev` and open [the local replay](http://127.0.0.1:3203). The page contains all data, code and fonts. You can switch metrics and catalog sizes, inspect a question, step through the calls and export JSON. The page cannot call a provider.

The build runs all 24 pairs against an in-memory MCP server. It saves `study.json`, `runs.csv` and `summary.json` under `build/`. The script knows which data calls to make. It constructs a keyword query from their names and searches again for any missing tools. It derives answers from returned records. This checks discovery, permissions, execution and scoring. Local token estimates count serialized inputs and scripted outputs. Local elapsed times exclude model inference. **The control cannot establish a live crossover.**

```sh
npm run lint
npm run typecheck
npm test
npm run test:browser
```

The last command uses a local Chrome installation. It exercises the replay with networking disabled at widths of 320, 390, 820 and 1,360 pixels.

## Run the paid pilot separately

A live run uses one OpenAI model for both arms and a fixed schedule. The model writes its own queries. Review the [plan](PLAN.md), the configured price assumptions and the spending cap before running. Set `OPENAI_API_KEY` in the local environment or an ignored `.env.local` file. To explicitly reuse the key file from EXP-002, append `--use-exp-002-key`. The program reads a single setting and leaves the file in place.

```sh
npm run capture -- --confirm-paid --budget-usd=<approved-amount>
```

Replace the placeholder with the approved dollar amount. Only this command enables paid calls. The runner checkpoints each attempt in `captures/pilot/study.json`. It refuses to overwrite an existing pilot. A complete capture also generates `captures/pilot/report/index.html`, a CSV, a summary and the trace JSON. Use `npm run report` to rebuild the report locally.

Keep incomplete attempts when investigating errors. Review the query text and trace metadata before sharing a recording. Store each live batch separately with the source revision, budget and limits. The replay contains the sample questions, search queries, matching tool names, action names, token counts, elapsed times and scoring diagnostics. It omits credentials, data call arguments, tool payloads and model answers.
