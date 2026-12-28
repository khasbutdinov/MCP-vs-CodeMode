# Agent Experiments

How do AI agents use tools, delegate work and check their answers? Each experiment includes its own setup, test cases and measurements when available.

| ID | Experiment | Status |
| --- | --- | --- |
| [EXP-001](experiments/exp-001/) | Classic Tool Calling vs Code Mode | [Eight paired runs](experiments/exp-001/results.json) · [Interactive results](https://khasbutdinov.github.io/ai-in-og/exp-001.html) |
| [EXP-002](experiments/exp-002/) | Single Agent with MCP vs Multi-Agent with A2A | Design |
| [EXP-003](experiments/exp-003/) | Static vs Dynamic Tool Discovery | Planned |
| [EXP-004](experiments/exp-004/) | MCP with vs without Prompt Caching | Planned |
| [EXP-005](experiments/exp-005/) | Agent Architectures for Upstream Workflows | Planned |

## Run EXP-001 locally

Use Node.js 22 and npm. The built-in simulation uses the bundled data and requires no provider key.

```sh
git clone https://github.com/khasbutdinov/agent-experiments.git
cd agent-experiments/experiments/exp-001
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). See the [experiment guide](experiments/exp-001/README.md) for testing, live model calls and their costs.

## Add an experiment

Use the next available folder in `experiments/`. Keep the ID stable. Each study owns its code, dependency files, tests, README and measured `results.json`. Run commands from that folder. For a Node.js experiment that supports the same checks, add its ID to the [CI matrix](.github/workflows/ci.yml).

Describe the research question, what changes between methods, what stays constant, the reference answer, the run procedure and the limits of the evidence. Keep credentials and private traces out of the repository. Only add results after a measured run.

For a study intended for the [Experiments section](https://khasbutdinov.github.io/ai-in-og/experiments.html), follow the [paired measurement format](https://github.com/khasbutdinov/ai-in-og/blob/main/EXPERIMENTS.md) and record the exact commit and experiment directory.

## License

[MIT](LICENSE)
