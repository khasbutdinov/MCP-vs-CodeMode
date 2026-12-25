# Code Mode vs Classic MCP

Live architecture benchmark comparing Classic MCP tool-calling with Code Mode and dynamic tool discovery.

Built by Nayil. AI agents and MCP architecture demo.

## What this is

A side-by-side runtime demo for SaaS and DevOps agent workloads. Both engines call the same 32 tool handlers and the same deterministic in-memory dataset covering GitHub, Linear, Stripe, Slack, and telemetry.

- **Classic MCP** loads all 32 JSON schemas into context and runs a sequential tool-calling loop. Intermediate payloads stay in the model context and add round trips.
- **Code Mode** calls `discover_tools`, receives a few typed stubs, then executes a JavaScript orchestration script in an isolated Node `vm` sandbox. The sandbox has a timeout and no `fs`, `net`, `process`, or `require` access. Only the distilled result comes back.

The sample data is local. The tool handlers and sandbox execution are real.

## Features

- 32 MCP tools with JSON Schema definitions and working handlers
- Four multi-step scenarios:
  - Q4 churn and refund audit
  - PR velocity and stale issue triage
  - Incident root-cause correlation
  - Enterprise account health scoring
- Side-by-side live execution, token accounting, and round-trip comparison
- Interactive sandbox editor: inspect, edit, and re-run the Code Mode script
- Schema inspector for all 32 tools and the discovered stubs
- Built-in engine mode with no API keys
- Optional BYOK mode: a visitor OpenAI or Anthropic key stays in browser memory and is sent only with the current request

## Local setup

```bash
npm install
npm run dev
npm test
```

The dev server listens on [http://localhost:3000](http://localhost:3000).

Other useful scripts:

```bash
npm run typecheck
npm run lint
npm run build
npm start
```

## Notes

No API key is required for the default demo. Live LLM mode is optional and never writes the visitor key to disk.
