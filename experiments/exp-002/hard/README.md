# EXP-002 · Hard tasks

[Original pilot](../pilot/README.md) · [Task definitions](../src/hard.ts) · [Reference data](references.json) · [Scripted traces](demo.json)

The [latest pilot](turns-40/README.md) doubled the model call limit for both methods. Open [Hard tasks](http://127.0.0.1:3202/hard) and select **Metrics** to compare it with the [20-call baseline](http://127.0.0.1:3202/hard/20). Both use the [repaired runner](rerun/README.md). The [first hard pilot](pilot/README.md) predates those fixes and has a [separate recording](http://127.0.0.1:3202/hard/first).

## Research question

Does delegation help when a single answer needs evidence from four or five systems, or when the agent has to compare multiple valid plans? The original pilot used two or three systems per task. Both architectures passed the same two questions. The new tasks test different skills on the same records. Each cohort has its own scores.

The [original pilot](../pilot/pairs.json) is pinned in Git at `2aa8542df50d35ad364262e3e8034cffcac9d3f2`. It includes separate logs for two debugging passes and the final four pairs.

| Task | Decision | Check that makes it harder |
| --- | --- | --- |
| Incident | Trace an error spike to the affected customer and calculate financial exposure. | Exclude staging. Verify the rollback. Follow the deployed commit to a closed PR and distinguish its customer issue from the incident follow-up. |
| Release | Build two release queues and total the ARR waiting on review. | Check failed PRs against acknowledgments in Slack. Separately join successful head checks, review state, a refund, an open issue and a loss of active seats. |
| Coverage | Group escalations by the assigned engineer’s time zone. | Reconcile Slack threads, issue ownership, refunds and open fixes. Count customers once and keep shifts with zero gaps. |
| Capacity | Maximize protected ARR with four engineer-days, then five. | Derive the cost of each eligible customer from multiple systems. Recompute the best subset for each budget and report the change in membership and ARR. |

## Controls

Both methods use the 32 original tools and the frozen synthetic data with seed `20261225`. The direct agent, coordinator and all five specialists use `gpt-5.4-mini-2026-03-17` in paid runs. Within each pilot the two methods have identical limits. The team shares one allowance across the coordinator and specialists. The four orders are AB, BA, AB and BA. Work from one method never enters the next context.

The question and decision rules are shared. Specialists receive the evidence format while the direct agent and coordinator receive the same final output specification. The live model chooses its own route. Reference data, scenario IDs and the expected list of systems stay out of the model input.

The primary score requires a match across all structured fields. The original `answersEqual` comparator ignores array order and the top-level prose summary. The fixed answer key is independent of the scripted solver, which uses HTTP responses. Tests check each required field, verify nested errors and compare the capacity solver with all 32 candidate subsets. The log records differing field names for diagnosis. A runtime error counts as a miss.

## Reproduce

Run the following from `experiments/exp-002` after `npm ci`.

```sh
npm test
npm run demo -- hard
npm run build
npm run dev
```

Open [Hard tasks](http://127.0.0.1:3202/hard) or the [scripted control](http://127.0.0.1:3202/hard/demo). **Task rules** opens the decision rules for the current question. The [original pilot](http://127.0.0.1:3202/) remains available. The offline control is `build/hard.html`.

The scripted control passed eight runs across the two architectures with no model requests. It validates the transport, joins, scorer and reference data. It provides no evidence about model accuracy or latency.

A paid pilot uses the same ignored `.env.local` setting as the original pilot. The capture commands spend money. Choose one configuration in a fresh working directory. The runner refuses to overwrite a previous capture. The report step only reads local measurements.

The 40-call pilot writes to `captures/hard-40/`. Its recorded replay also builds offline as `build/hard-40.html`.

```sh
npm run capture -- hard --turns=40 --confirm-paid --budget-usd=2.00
npm run report -- hard --turns=40
```

The default 20-call pilot writes to `captures/hard/`.

```sh
npm run capture -- hard --confirm-paid --budget-usd="$APPROVED_HARD_USD"
npm run report -- hard
```

After a full paid capture, the report command writes `captures/hard/replay.html` and `captures/hard/report.html`. The original pilot and its main-study export reject hard-task IDs. Results from one pair per task are exploratory. The scenario change also changes the work each model must do, so a change in score alone cannot explain why a method did better.
