# EXP-004 · Final paid replication

This is a new, independent execution of the [original protocol](../PLAN.md) after the [Slack history audit](../audit/README.md). The primary question is whether caching lowers the estimated cost of a complete batch while matching or exceeding the number of correct answers.

## What stays fixed

Run the same four questions six times in the original balanced order, with the same 32 tools, scoring, GPT-6 Luna model, service tier, token limits and cache policies. The only fixture change is the normalization of Slack history timestamps in `a1f243f`. The [control](control/README.md) verifies the complete schedule. All 48 attempts use fresh conversations. Use one fresh cache routing key for the batch. Retain all attempts including failures. No paid warm-up or retry.

The local cap is $1.00. The reservation at maximum input and output allowances is $0.984 for 24 pairs. We checked the [standard rates](https://developers.openai.com/api/docs/pricing) on December 28, 2026. Per million tokens, the rates are $0.10 for ordinary input, $0.125 for 30-minute writes, $0.01 for reads and $0.50 for output. Report estimated charges from provider usage separately from the conservative budget guard.

## Decision and diagnostics

Keep the original decision rule. Require a complete valid batch, no Off cache activity, at least one On read, at least one correct answer, a lower total On cost and at least as many correct On answers. Publish the outcome even if the rule fails. Compare the first pilot and this replication separately. No pooling or retrospective rescoring.

Report accuracy by question, the four quality measures, the cache discount on fixed On traffic, reads and writes, tool errors, and timing. Reconcile model turns with tool batches and final replies. Count single-call batches, compare ordered names and arguments, and verify bounded Slack histories against the fixture. For elapsed time report group medians, paired median change, faster-pair count and mean elapsed time per request. Also inspect opening requests separately by round one and later rounds. These requests have matched inputs within pairs. Generated outputs, backend load and network delays may differ. This is an end-to-end agent study. A controlled first-token latency benchmark would be a separate experiment.
