# EXP-004 · Protocol before the paid pilot

**Question.** For a direct MCP agent with a stable catalog, does prompt caching reduce the total model bill while preserving answer quality? How do first requests, subsequent tool turns and repeated tasks differ?

## Intervention

Both arms use the OpenAI Responses API, `gpt-6-luna`, standard processing, no reasoning effort, JSON output, parallel function calls and `store: false`. Use the same model in both arms and record its returned version on each request. A change of version aborts the batch. GPT-5.4 mini in EXP-003 supports implicit caching only. This design uses a model that can explicitly avoid both reads and writes. Results from the two experiments cannot be compared as a model benchmark.

| Arm | `prompt_cache_options` | Expected behavior |
| --- | --- | --- |
| A · Cache off | `{"mode":"explicit","ttl":"30m"}` with zero breakpoints | Zero billed reads and writes on every request |
| B · Cache on | `{"mode":"implicit","ttl":"30m"}` | Provider selects breakpoints. Both writes and misses carry a cost. Reads are measured. |

The [OpenAI prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching) describes explicit mode without breakpoints, implicit mode, routing and usage fields. Both arms send the same batch-scoped `prompt_cache_key`. The key is a routing hint. The cache policy determines the treatment. There are no random prompt prefixes, extra warm-ups, artificial padding or cache-busting tool changes. The first round stays in the total. We cannot force a cache hit or guarantee a cold first request.

Each attempt starts with an empty local conversation. The model selects tools and receives complete MCP results. Past Responses items stay in memory for the current attempt. Function results are appended in call order. The first request in a pair must be byte-identical after removing the cache settings. The [adapter](src/provider.ts) records a SHA-256 digest for each such request. The mock requires matching digests throughout each pair. Paid attempts can diverge after the first response.

## Workload and order

- Use the [EXP-003 V2 fixtures](../exp-003/src/v2/fixtures.ts), the original four questions, the same application instructions, fixed data clock, seed 20261225 and all 32 original tools. Both arms use the same [MCP gateway](../exp-003/src/catalog.ts) per pair and the same [direct agent](../exp-003/src/run.ts). The tool catalog stays static, with tools omitted only on a forced answer turn.
- Run the Q4 refund audit, PR triage, incident correlation and account health ranking once per round. Six rounds give 24 pairs and 48 attempts, all sequential. The [schedule](src/policy.ts) rotates tasks. Each arm starts three times per question, twice per round and three times in each of the four positions. Keep repeated observations grouped by question.
- Keep one attempt per arm. Allow up to 20 model requests, 64 tool actions, four concurrent actions, 180 seconds, 100,000 cumulative input tokens, 16,000 cumulative output tokens and 4,800 output tokens per response. No retries.
- Before live capture the scripted controller must earn full credit on every measure in all 48 attempts. Test the paid transport with local fixtures. Retain failures in the study. Never substitute scripted answers for missing model responses.

## Measurements and decision

1. **Primary outcome.** Sum estimated cost across all attempts in each arm. Include cache writes, reads, uncached input, output, failed attempts and all tool turns. Report `1 − cost_on / cost_off`. A positive result requires at least one billed read in On, a strictly lower total cost, at least one correct answer in the study and no loss in the count of correct answers. Report zero reuse separately. Stop on any cache activity in Off. An incomplete batch cannot produce a verdict.
2. **Accuracy.** Match the structured answer using [V2 grading](../exp-003/src/v2/grading.ts). Retain per-attempt tool selection F1, data completeness, calculation score and final match. An absent answer earns zero on the last two measures. Show correct answers by question and the number of pairs where both passed.
3. **Timing.** Measure wall time from the agent loop through the last model or tool response, including request preparation and local MCP execution. Exclude setup, grading and checkpoint writes. Report each arm's median, median paired difference (On minus Off) and how often On finished faster. Timing is secondary. The client does not measure time to first token.
4. **Mechanism.** Record prompt, output, read and write tokens per request. Token hit rate is total read tokens divided by total input. Request hit rate is the fraction of requests with any read. Separate opening requests from follow-ups and round one from later rounds. Report tool errors, terminal errors, answer counts and total requests.
5. **Price check.** Reprice the observed On traffic with all input at the ordinary rate. The difference from its cache-adjusted price isolates the direct billing effect on that traffic. The primary comparison uses the independently executed Off arm. The model can take different paths, so the two savings figures can disagree.

This is a descriptive pilot on four recurring questions, one model and one catalog. Report uncertainty from changing model outputs, shared infrastructure and the limited variety of tasks. No timing or cost advantage is assumed.

## Cost controls

Use [GPT-6 Luna standard prices](https://developers.openai.com/api/docs/models/gpt-6-luna) and the [current pricing table](https://developers.openai.com/api/docs/pricing). The per-request input limit stays below the 272,000-token long-context threshold.

| Category | USD per million tokens |
| --- | ---: |
| Ordinary input | 0.10 |
| 30-minute write | 0.125 |
| Read | 0.01 |
| Output | 0.50 |

Ordinary input equals total input minus reads and writes. Each token belongs to exactly one billing category. The same-traffic saving in USD is `(0.09 × reads − 0.025 × writes) / 1,000,000`. Prices are estimates based on API usage.

Reserve the maximum write rate for all input plus the output allowance. That is $0.0205 per attempt, $0.041 per pair and $0.984 for all 24 pairs under the stated limits. A budget is required before any provider request. The runner checks remaining headroom before each pair, uses a conservative local input estimate, records returned counts before parsing answers and stops on unknown usage, incompatible rates, model drift or an allowance overrun. A local guard cannot enforce a provider-side billing limit.

## Evidence

Checkpoints contain public-facing assistant text, tool arguments, record IDs, usage, errors and timings. Keep headers, credentials, encrypted reasoning and complete tool payloads out of the archive. Save the raw answer even when JSON parsing fails. Keep the full batch separate from the offline control. Review every archive for sensitive material before publication.
