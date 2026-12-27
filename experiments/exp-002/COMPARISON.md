# EXP-002 · What did delegation buy us?

Retrospective comparison · December 27, 2026 · Part 2 of 2

[Read the source review first](LITERATURE.md) · [Run history](../../EXPERIMENTS.md) · [Pre-capture plan](medium/PLAN.md) · [Interactive replay](medium/replay.html)

**We observed a benefit for the team on two list-building questions. We did not isolate an advantage of the A2A protocol.** The more useful engineering question is how much work a specialist can finish before it needs another specialist's context.

## Order of evidence

1. The [medium protocol](medium/PLAN.md) at §faf5b52§ predicted a difference between collecting independent lists and joining records. It preceded the paid capture. Measurements were archived at §60715bc§.
2. The [external review](LITERATURE.md) at §7e78763§ was written after those runs, before reopening the local measurements for this comparison. The reviewer had prior exposure to the outcomes. The literature provides context, with no independent blind validation.
3. The analysis below checked the saved results and the execution path. No model request was replayed or excluded. The original pilot, hard series and medium study remain separate.

## Evidence by question

| Source-based expectation | Recorded evidence | Judgment |
| --- | --- | --- |
| E1 · Self-contained work may benefit from specialization. | M1 and M3 each scored 0/4 for Direct and 2/4 for the team. Together the team used 133,692 tokens versus 144,048 for Direct. | Consistent across both domains. Two distinct questions leave substantial uncertainty. |
| E2 · Coordination can become costly when evidence must cross boundaries. | On M2 Direct led 3/4 to 2/4. On M4 both scored 0/4. The combined 3/8 to 2/8 difference comes from a single task. | Weak evidence. Both tasks permit parallel retrieval. A join is a synthesis requirement, unlike strictly serial planning. The M4 tie supplies no ranking. |
| E3 · Coordinators tend to add work. | Across medium tasks Direct made 53 model calls and the team 173. Direct was faster in 15/16 pairs. Median latency was 5.84 versus 9.68 seconds. | Consistent for elapsed time and model calls. Token totals depend on the workload. Even on lists where the team used fewer tokens, it generated 13,499 output tokens versus 5,510, which raised API cost. |
| E4 · A higher cap need not produce better answers. | On the [repaired hard pilot](hard/rerun/README.md), three team attempts used all 20 calls. At [40 calls](hard/turns-40/README.md) none hit the new ceiling, and the team still scored 0/4. | The earlier limit was binding. Removing it was insufficient. No claim that more calls hurt accuracy is warranted. |
| E5 · Interoperability is A2A's distinctive value. | All 49 medium delegations used A2A SendMessage over local HTTP. Both architectures used MCP. The five endpoints shared one process, codebase, provider and model. | Untested. The experiment did not vary service ownership, runtime, lifecycle or transport while holding the team fixed. |
| E6 · Simpler alternatives deserve a controlled comparison. | The [original pilot](pilot/README.md) gave each architecture 2/4. [EXP-001](../exp-001/results.json) separately found 6/8 for Code Mode and 4/8 for Classic on the original questions. | EXP-001 motivates a code-based control. Its result cannot rank Code Mode on the medium tasks. |

The medium team produced five exclusive wins versus two for Direct. Both matched once and both missed eight times. Reversing order did not remove the descriptive list advantage. The team scored 1/4 when Direct went first and 3/4 when the team went first, while Direct scored zero in both groups. The split is too small to estimate an order effect. [Paired observations](medium/pairs.json) · [Grouped scores](medium/comparison.json)

## When would it pay?

The two list tasks delivered four additional correct answers at an extra **$0.02219** with fixed uncached prices or **$0.06911** using the reported cache hits. Per additional correct answer that is **$0.00555** or **$0.01728**, respectively. The median time rose from 5.67 to 7.39 seconds. In this sample, a buyer valuing each extra correct list answer above 1.73 cents would cover the observed incremental API cost alone. Waiting time, verification, integration, maintenance and the consequences of a wrong answer remain unpriced.

On the joined tasks the team cost more and delivered one fewer match. Across all medium attempts, cache sensitivity changes the ranking on cost per correct answer. Direct versus team is $0.09755 versus $0.06833 without cache savings and $0.05366 versus $0.05751 with them. This is why the primary comparison used fixed list prices and the report shows both. [Cost definitions and measurements](medium/README.md)

## Where did the time go?

An A2A call encloses the specialist's own model and tool calls. Adding those nested durations to the outer request double-counts the work. For each arm, merge overlapping model-request intervals inside each attempt, sum the resulting lengths across attempts, then divide by the sum of recorded wall times. [Timer implementation](src/run.ts) · [Network implementation](src/network.ts)

| Medium sample | Elapsed across 16 attempts | Time with at least one model request in flight | Share |
| --- | ---: | ---: | ---: |
| Direct MCP | 94.984 s | 94.217 s | 99.19% |
| A2A + MCP | 164.708 s | 164.391 s | 99.81% |

This is a new descriptive analysis of the saved spans. In-flight time includes provider and network waiting. Local processing can overlap with it. The residual cannot be interpreted as pure transport overhead. Direct's MCP calls overlapped in all 16 attempts, so a parallel team was already competing against an agent capable of parallel retrieval.

## What to build and what to measure next

- For a known set of independent lists, benchmark fixed parallel requests with a deterministic merge. [Google distinguishes fixed parallelism from model routing](https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system).
- For exact joins, counting and money, return typed records with stable IDs and compute the final result in code. Check it against a fresh reference. [Anthropic describes this approach](https://www.anthropic.com/research/code-execution-with-mcp).
- For exploratory investigations, test narrowly scoped specialists with explicit evidence contracts and a final verifier. [Anthropic's research system](https://www.anthropic.com/research/multi-agent-research-system) provides a design example.
- For separate teams or vendors, use A2A when the interface, discovery, state or operational independence has value. [Google ADK](https://adk.dev/a2a/intro/) recommends local calls for tightly coupled components.

The most informative control is the same coordinator and specialists connected by in-process messages. Compare that team with the current A2A team using identical prompts, evidence serialization, scheduling and budgets. To isolate communication overhead, replay fixed exchanges with deterministic workers and measure setup separately from steady-state calls. To test interoperability, swap a separately deployed worker and measure integration changes, task completion and recovery after interruption. Evaluate accuracy on fresh questions with matched output size and independent references. No additional study has been run.

## Reproduce the timing check

Run this JavaScript with Node in `experiments/exp-002`. It prints elapsed milliseconds, the union of model intervals in milliseconds, its percentage of elapsed time and the number of attempts with overlapping MCP requests. It reads only the archived traces.

```js
const { pairs } = require("./medium/pairs.json");
for (const method of ["directMcp", "a2aMcp"]) {
  let wall = 0, busy = 0, overlaps = 0;
  for (const pair of pairs) {
    const { trace, latencyMs } = pair.measurements[method];
    wall += latencyMs;
    let end = 0, previousToolEnd = 0, concurrentTools = false;
    for (const s of [...trace].sort((a, b) => a.startMs - b.startMs)) {
      const stop = s.startMs + s.durationMs;
      if (s.kind === "model") {
        busy += Math.max(0, stop - Math.max(s.startMs, end));
        end = Math.max(end, stop);
      } else if (s.kind === "mcp") {
        if (s.startMs < previousToolEnd) concurrentTools = true;
        previousToolEnd = Math.max(previousToolEnd, stop);
      }
    }
    if (concurrentTools) overlaps++;
  }
  console.log(method, wall, busy.toFixed(1), (100 * busy / wall).toFixed(2), overlaps);
}
```
