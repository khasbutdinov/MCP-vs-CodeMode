# EXP-001 · Classic Tool Calling vs Code Mode

[All experiments](../../README.md) · [Published study](https://khasbutdinov.github.io/ai-in-og/exp-001.html) · [Eight paired runs](results.json)

Interactive architecture demo comparing Classic MCP-style tool calling with Code Mode and dynamic tool discovery.

Built by Nayil Khasbutdinov. AI agents and MCP architecture demo.

## What this is

A side-by-side runtime demo for SaaS and DevOps agent workloads. Both engines call the same 32 tool handlers and the same deterministic in-memory dataset covering GitHub, Linear, Stripe, Slack, and telemetry.

- **Classic MCP** loads all 32 JSON schemas into context and runs a tool-calling loop that can batch independent calls in one round. Intermediate payloads stay in the model context.
- **Code Mode** calls `discover_tools`, receives up to 12 namespace-diversified typed stubs with exact TypeScript return interfaces, then executes a JavaScript orchestration script in a Node worker. Only the distilled result comes back.

The sample data is local. The tool handlers and sandbox execution are real.

## Modes

- **Built-in Simulation Mode** needs no API key. Handlers and the sandbox run for real. LLM turns, token bills, and round-trip latency are modeled so the architecture is visible without calling a provider.
- **Live LLM Mode (BYOK)** uses a visitor OpenAI or Anthropic key. The key stays in browser memory and is sent only with the current request. In this mode the model discovers tools and writes the Code Mode script itself. If that script fails, the demo feeds the sanitized sandbox error back for one repair round and counts those tokens.

Live OpenAI calls use `gpt-5.4-mini`. Live Anthropic calls use `claude-haiku-4-5`. Built-in cost estimates use the same `gpt-5.4-mini` list prices. The UI shows estimated cost **without prompt caching** and **with prompt caching**.

## Features

- 32 tools with JSON Schema definitions and working handlers
- Four multi-step scenarios:
  - Q4 churn and refund audit
  - PR velocity and stale issue triage
  - Incident root-cause correlation
  - Enterprise account health scoring
- Side-by-side execution, token accounting, cached vs uncached cost, and round-trip comparison
- Independent ground-truth checks: Classic vs dataset, Code Mode vs dataset, and Classic vs Code Mode agreement
- Sandbox editor: inspect, edit, and re-run a Code Mode script with **Re-run edited script**
- Schema inspector for all 32 tools and the discovered stubs

## Local setup

```bash
cd experiments/exp-001
npm ci
npm run dev
```

The dev server listens on [http://localhost:3000](http://localhost:3000).

Stop the development server before building and serving the production app on the same port. Run these commands from `experiments/exp-001/`.

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm start
```

## Capture real live runs

The checked-in capture contains eight live pairs. A new capture overwrites this experiment's `results.json` on the first completed run. Use a separate checkout to retain the published file. Provider calls may incur charges. To capture 5–10 pairs, start the server in one terminal.

```bash
npm run build
npm start
```

In another terminal in the same experiment directory, set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` in the environment. Choose one provider.

```bash
LLM_PROVIDER=openai npm run capture-results
# or
LLM_PROVIDER=anthropic npm run capture-results
```

The helper writes `results.json` from actual `/api/benchmark` streams after each completed run, so earlier captures survive a later failure. Each run records `answersMatch` plus `classicMatchesGroundTruth` and `codeModeMatchesGroundTruth`. The file summary includes those accuracy counts when the fields are present, and older captures without them still load. If a run fails, the error names the engine and its message. Do not hand-edit that file with invented numbers.

## What is real vs modeled, and limitations

- Built-in Simulation Mode does **not** call a live LLM. Classic and Code Mode answers come from real handlers and a real sandbox. Token counts for modeled turns are computed with `gpt-tokenizer`.
- Live LLM Mode calls the provider named above. Classic MCP can issue parallel tool calls in one round, matching current tool-calling APIs.
- This project does **not** embed the MCP SDK or speak MCP JSON-RPC. Both engines use an in-process tool-dispatch loop over the same handlers.
- Prompt-cache costs are estimates. Built-in mode models a repeated schema/system prefix. Live mode uses provider usage fields when they are present.
- Code Mode in Built-in Simulation Mode executes the checked-in scenario script. That script is an architecture illustration, not a measured model completion. Live Mode is the path where a model writes the script.
- The sandbox runs in a worker with `node:vm`, a timeout, memory limits, a 256 tool-call safety cap, and a blocked-API list. **`node:vm` is not a hardened multi-tenant security boundary.** Node documents that `vm` is not a security mechanism. A public deployment should isolate `/api/sandbox` in a container or microVM such as gVisor or Firecracker, or set `ALLOW_CUSTOM_SANDBOX=false` to disable visitor-supplied scripts.
- No hosted demo URL is published with this repository.

## License

MIT. See [LICENSE](../../LICENSE).
