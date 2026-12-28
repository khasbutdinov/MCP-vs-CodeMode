# Agent Experiments

[Run history and findings](EXPERIMENTS.md) · [14 batches and source commits](history/README.md) · [160 recorded pairs](EXPERIMENTS.csv) · [Latest paid results](experiments/exp-004/v2/README.md)

How do AI agents use tools, delegate work and check their answers? Each experiment includes its own setup, test cases and measurements when available.

| Experiment | Question | Status |
| --- | --- | --- |
| [EXP-001](experiments/exp-001/) | How does direct tool calling compare with Code Mode? | [Three stages](history/README.md) · [Final eight pairs](experiments/exp-001/results.json) · [Interactive results](https://khasbutdinov.github.io/ai-in-og/exp-001.html) |
| [EXP-002](experiments/exp-002/) | When does delegating to specialists through A2A help an agent using MCP? | [Original](experiments/exp-002/pilot/README.md) · [Medium](experiments/exp-002/medium/README.md) · [Hard](experiments/exp-002/hard/README.md) · [Latest replay](experiments/exp-002/medium/replay.html) |
| [EXP-003](experiments/exp-003/) | At what catalog size does on-demand tool discovery pay off? | [Pilot complete](experiments/exp-003/README.md#final-finding) · [V2 rerun](experiments/exp-003/v2/README.md) · [V2 replay](experiments/exp-003/v2/replay.html) · [Answers](experiments/exp-003/v2/answers.json) · [First pilot](experiments/exp-003/pilot/README.md) · [First replay](experiments/exp-003/pilot/replay.html) · [Original protocol](experiments/exp-003/PLAN.md) · [Offline control](experiments/exp-003/control/README.md) |
| [EXP-004](experiments/exp-004/) | Does prompt caching reduce MCP task cost at equal or better accuracy? | [Final results](experiments/exp-004/v2/README.md) · [Replay](experiments/exp-004/v2/replay.html) · [Answers](experiments/exp-004/v2/answers.json) · [Protocol](experiments/exp-004/v2/PLAN.md) · [Control](experiments/exp-004/v2/control/README.md) · [Pilot audit](experiments/exp-004/audit/README.md) · [Original pilot](experiments/exp-004/pilot/README.md) |
| [EXP-005](experiments/exp-005/) | To be defined | Reserved |

## Run EXP-001 locally

Use Node.js 22 and npm. The built-in simulation uses the bundled data and requires no provider key.

```sh
git clone https://github.com/khasbutdinov/agent-experiments.git
cd agent-experiments/experiments/exp-001
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). See the [experiment guide](experiments/exp-001/README.md) for testing, live model calls and their costs.

## Run EXP-002 locally

Open the [recorded OpenAI pilot](experiments/exp-002/pilot/replay.html) directly after downloading the repository, or run the local server from the repository root. Neither option makes paid requests.

```sh
cd experiments/exp-002
npm ci
npm run dev
```

Open [the medium pilot](http://127.0.0.1:3202/medium), [the original pilot](http://127.0.0.1:3202), [the hard tasks](http://127.0.0.1:3202/hard) or [the scripted demo](http://127.0.0.1:3202/medium/demo). The [guide](experiments/exp-002/README.md) covers standalone replay, tests and the separate measurement procedure.

## Run EXP-003 locally

Open the [V2 replay](experiments/exp-003/v2/replay.html) for all 24 new pairs, the four quality measures and the model's answers. Run `node experiments/exp-003/v2/check.mjs` from the root to reproduce the report numbers offline. For the new scripted control, run `npm run control:v2` after installing dependencies in `experiments/exp-003`. Open `build/v2/index.html`.

Open the [recorded OpenAI pilot](experiments/exp-003/pilot/replay.html) directly. To verify the 24 pairs offline, run `node experiments/exp-003/pilot/check.mjs` from the repository root with Node.js 22 or newer. To run the separate scripted control, use the following commands.

```sh
cd experiments/exp-003
npm ci
npm run build
```

Open `build/index.html` to compare the same questions with 12, 16, 24, 32, 64 and 96 tools. This scripted control runs offline. The [guide](experiments/exp-003/README.md) describes the separate paid pilot.

## Run EXP-004 locally

Open the [final replay](experiments/exp-004/v2/replay.html) directly. Run `node experiments/exp-004/v2/check.mjs --check` to verify all 191 model requests and 456 MCP calls. To check the measurements across all four studies, run `python3 history/verify.py`.

Read the [request audit and Slack correction](experiments/exp-004/audit/README.md) alongside the [original paid replay](experiments/exp-004/pilot/replay.html). Run `node experiments/exp-004/pilot/check.mjs` and `node experiments/exp-004/audit/check.mjs` from the root to verify the 24 pairs offline.

Run `npm ci` and `npm run build` in [experiments/exp-004](experiments/exp-004/). Open `build/index.html` to compare the two cache policies on the same 32 MCP tools. The offline script checks the four questions across six rounds. Live model measurements require a separate, budgeted command.

## Add an experiment

Use the next available folder in `experiments/`. Keep the ID stable. Each study owns its code, dependency files, tests, README and measured `results.json`. Run commands from that folder. For a Node.js experiment that supports the same checks, add its ID to the [CI matrix](.github/workflows/ci.yml).

Describe the research question, what changes between methods, what stays constant, the reference answer, the run procedure and the limits of the evidence. Keep credentials and private traces out of the repository. Only add results after a measured run.

For a study intended for the [Experiments section](https://khasbutdinov.github.io/ai-in-og/experiments.html), follow the [paired measurement format](https://github.com/khasbutdinov/ai-in-og/blob/main/EXPERIMENTS.md) and record the exact commit and experiment directory.

## License

[MIT](LICENSE)
