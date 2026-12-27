# Choosing between direct tools and delegation

Source review · December 27, 2026 · Part 1 of 2

This note records a decision framework from protocol authors, implementation guides and original studies. It was prepared before reopening the local measurements for the comparison. The reviewer had already seen earlier project results in conversation. This is a retrospective review, with no claim of blinding or independent replication.

## Three decisions

1. **What does the caller need?** An operation with defined inputs and outputs can be a tool. An independently managed system that takes responsibility for an outcome may warrant an agent interface.
2. **How should the work be divided?** Start with a single agent or a fixed workflow. Test additional workers when context isolation, specialized search or parallel investigation may justify their cost.
3. **How should components communicate?** An in-process call can be sufficient for components deployed together. A shared agent protocol becomes useful across service, ownership or framework boundaries. Both approaches can use MCP.

These are separate decisions. Adding workers does not by itself require an agent-to-agent protocol.

## What the creators say

**MCP.** David Soria Parra and Justin Spahr-Summers designed a shared way for AI applications to connect to tools and data. Anthropic's announcement described the integration problem. The MCP architecture leaves model use and context management to the application. It sets no required number of agents. [Creators’ account](https://blog.modelcontextprotocol.io/posts/mcp-turns-two/) · [Anthropic launch](https://www.anthropic.com/news/model-context-protocol) · [MCP scope](https://modelcontextprotocol.io/docs/learn/architecture)

**A2A.** In Google's launch article, Rao Surapaneni, Miku Jha, Michael Vakoc and Todd Segal describe communication across agents built by different vendors or using different frameworks. A client discovers capabilities from an Agent Card and hands off a goal. The remote agent can handle its own planning and tools without exposing its internals. [Google launch](https://developers.googleblog.com/en/a2a-a-new-era-of-agent-interoperability/) · [A2A maintainers on how the two protocols work together](https://a2a-protocol.org/latest/topics/a2a-and-mcp/)

**When to pay for a remote interface.** Google's ADK guide recommends local subagents for tightly coupled internal work, especially when latency matters. A2A makes sense for separately deployed agents, other owners, different runtimes or a shared interface contract. An immediate interaction can return a Message. For work that needs tracking, a Task can report progress, request input, deliver artifacts or terminate. A long conversation is optional. [ADK selection guide](https://adk.dev/a2a/intro/) · [A2A task lifecycle](https://a2a-protocol.org/latest/topics/life-of-a-task/)

## How to choose an implementation

| Workload | Starting design | Why and how to test it |
| --- | --- | --- |
| Look up a ticket, update a record, follow a short chain of queries | Single agent and well-defined tools | Keep shared state in one place. Improve names, filters, schemas and tool responses before adding agents. [Google Cloud](https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system) · [Anthropic tools guide](https://www.anthropic.com/research/writing-tools-for-agents) |
| Repeated queries or calculations with known rules | Fixed workflow, typed tool or code over MCP | Filter, join, deduplicate and aggregate records in code. Return only the relevant evidence. Compare against a model doing those operations in context. [Anthropic on code execution](https://www.anthropic.com/research/code-execution-with-mcp) |
| Independent branches known upfront | Parallel tool calls or fixed parallel workers | Dispatch work directly and merge the results. A model need not choose the branches. Measure latency against an already parallel baseline. [Google Cloud design patterns](https://docs.cloud.google.com/architecture/choose-design-pattern-agentic-ai-system) |
| Open-ended research where the next branch depends on discoveries | Coordinator with specialists | Give each worker a bounded objective, evidence format, sources and stopping condition. Keep the coordinator responsible for synthesis and verification. [Anthropic on workflows](https://www.anthropic.com/research/building-effective-agents) · [Anthropic Research implementation](https://www.anthropic.com/research/multi-agent-research-system) |
| A supplier, partner or separate department owns the process | A2A between services, tools inside each service as needed | Agree on capabilities and outputs. Use a trackable task if the remote party can pause or request input. Evaluate integration effort, compatibility and recovery. [Google developer guide](https://developers.googleblog.com/en/developers-guide-to-ai-agent-protocols/) · [ADK guidance](https://adk.dev/a2a/intro/) |

## Evidence and counterevidence

- **Production experience.** Anthropic found that separate research contexts can compress large, independent searches. Complex shared state and frequent dependencies make coordination harder. The team's often cited 15× token figure uses ordinary chat as the denominator. It is unsuitable as a presumed multiplier over a tool-using agent. [Hadfield and colleagues](https://www.anthropic.com/research/multi-agent-research-system)
- **Controlled architecture study.** The April 2026 revision by Kim and colleagues reports 260 configurations across six benchmarks. Some decomposable financial analyses benefited, while sequential planning could deteriorate. Those experiments concern agent organization. No universal dollar threshold or protocol ranking follows. The earlier Google article covered 180 configurations. These are versions of the same work. [Paper, revision 3](https://arxiv.org/abs/2512.08296v3) · [Google Research overview](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/)
- **Stronger baseline.** Xu and colleagues found that one model applying a comparable workflow over multiple turns can match homogeneous teams across the settings they studied. The choice of single-agent baseline can change the conclusion. This is a reason to test the same decomposition without separate agents. [Research preprint](https://arxiv.org/abs/2601.12307)
- **Protocol comparison.** Predoaia and colleagues implemented one collaboration twice, using MCP and A2A. They describe a lighter MCP integration and richer built-in support for coordination in A2A. Both implementations were multi-agent. The authors explicitly present a qualitative engineering comparison and do not estimate an accuracy or speed gain. [Full study](https://arxiv.org/html/2607.23884v1)
- **Failure analysis.** The MAST researchers distinguish system design issues, coordination failures and verification gaps. A failed final answer alone cannot identify which occurred. [Cemri and colleagues](https://arxiv.org/abs/2503.13657)

## Expectations to check against measurements

These are reviewer interpretations of the sources. They are directional hypotheses for a retrospective comparison.

| ID | Expectation | Evidence that would challenge it or leave it unresolved |
| --- | --- | --- |
| E1 | Specialization is likelier to help when each branch can return a self-contained result. | If a well-tuned single agent matches the team on independent work, the value of extra agents is unproven. |
| E2 | Dependencies and shared state can consume the benefits of extra workers. | A team advantage on dependent tasks would challenge this expectation. A join across parallel results is a weaker test than sequential planning. |
| E3 | Dynamic coordination usually adds model work and can increase cost and latency. | Compare actual calls, tokens, prices, cache use and elapsed time separately. A parallel critical path can reverse a latency comparison. |
| E4 | Access to more calls alone cannot guarantee correctness. | Check actual use, other limits and final-answer completion before attributing a failure to budgets. |
| E5 | A2A's distinctive payoff is interoperability between autonomous services. | A quality comparison with changing worker count cannot identify protocol effects. Hold the agents and assignments constant and vary the messaging layer. |
| E6 | Fixed parallel dispatch, a stronger single-agent workflow and code-based aggregation are credible alternatives. | Only a matched comparison can establish whether any is better. |

The decision to delegate should reflect the value of additional correct outcomes, waiting time, API costs and engineering overhead. An API break-even estimate alone cannot establish production return on investment.
