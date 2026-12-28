# Measurement history · EXP-001 to EXP-004

**All 14 recorded paid batches can be traced to their result files in Git.** The [ledger](../EXPERIMENTS.csv) contains 160 pairs, or 320 attempts. The three original EXP-002 revisions share one result commit. This archive preserves their separate measurements, but Git cannot recover an individual runner revision for each of the first two. A measurement commit records a batch of attempts.

[Findings and methodology](../EXPERIMENTS.md) · [Verification script](verify.py) · [Latest report](../experiments/exp-004/v2/README.md)

| Study | Stage | Pairs | Result commit | Recorded source |
| --- | --- | ---: | --- | --- |
| EXP-001 | Untyped discovery | 8 | `06ab081` | [Snapshot](exp-001-untyped.json) |
| EXP-001 | Typed discovery | 8 | `972f1dd` | [Snapshot](exp-001-typed.json) |
| EXP-001 | Ground-truth scoring | 8 | `742ecd2` | [Measurements](../experiments/exp-001/results.json) |
| EXP-002 | Original V1 | 4 | `2aa8542` | [Measurements](../experiments/exp-002/pilot/v1.json) |
| EXP-002 | Original V2 | 4 | `2aa8542` | [Measurements](../experiments/exp-002/pilot/v2.json) |
| EXP-002 | Original V3 | 4 | `2aa8542` | [Measurements](../experiments/exp-002/pilot/pairs.json) |
| EXP-002 | Hard, first run | 4 | `eda13c4` | [Measurements](../experiments/exp-002/hard/pilot/pairs.json) |
| EXP-002 | Hard, repaired | 4 | `1f591b4` | [Measurements](../experiments/exp-002/hard/rerun/pairs.json) |
| EXP-002 | Hard, 40 calls | 4 | `a4fcee7` | [Measurements](../experiments/exp-002/hard/turns-40/pairs.json) |
| EXP-002 | Medium | 16 | `60715bc` | [Measurements](../experiments/exp-002/medium/pairs.json) |
| EXP-003 | First pilot | 24 | `4151371` | [Traces](../experiments/exp-003/pilot/study.json) |
| EXP-003 | V2 rerun | 24 | `0cb2485` | [Traces](../experiments/exp-003/v2/study.json) |
| EXP-004 | Original pilot | 24 | `2fb0aaf` | [Traces](../experiments/exp-004/pilot/study.json) |
| EXP-004 | Corrected final run | 24 | `9147b30` | [Traces](../experiments/exp-004/v2/study.json) |

## What survives at each stage

- **EXP-001.** The two snapshots above are byte-for-byte copies of `results.json` at the listed commits. They record agreement and usage. Independent scoring was introduced in `bf869f1` and captured at `742ecd2`. The final file moved into the EXP-001 directory at `1355bd2`. The snapshots lack complete assistant transcripts.
- **EXP-002.** The [original pilot log](../experiments/exp-002/pilot/README.md) documents the three revisions. Git records the first hard setup at `2312ace`, recovery changes at `1c8b0cd`, the 40-call configuration at `4557b70` and the medium protocol at `faf5b52`. The [main study](../experiments/exp-002/plan.json) with 40 new pairs was proposed separately and has no measured batch.
- **EXP-003.** The first plan and control were recorded at `8544164` and `7faf0e9`. The [audit](../experiments/exp-003/audit/README.md) at `f8b80c2` preceded the V2 changes at `fd59718`. Both the [V2 control](../experiments/exp-003/v2/control/study.json) and paid run used that revision. Their files were committed together at `0cb2485`. The first pilot retained actions and metrics. V2 added model answers, arguments, evidence and four quality measures. A [later Slack audit](../experiments/exp-004/audit/README.md) identified one V2 attempt that encountered the date bug and still passed.
- **EXP-004.** The first plan and control were recorded at `220bd18` and `bcfb3cb`. The [audit](../experiments/exp-004/audit/README.md) and date correction are at `a1f243f`. The [final plan](../experiments/exp-004/v2/PLAN.md) and [offline control](../experiments/exp-004/v2/control/README.md) are at `d3ca1a6`. The two paid studies have distinct files and result commits.

## How to verify

On December 28, 2026 we also compared the 11 local paid capture files for EXP-002 through EXP-004 with the corresponding tracked sources. All matched byte for byte. Private capture directories stay outside the archive.

From the repository root or an extracted archive, run `python3 history/verify.py`. It rebuilds all data rows from the saved JSON files and compares them with the ledger. Add `--csv` to emit the reconstructed rows. The script requires Python 3 and the standard library. It makes no API calls.

In a full Git checkout of this branch, run `python3 history/verify.py --git`. This also checks that each result commit is an ancestor of the current checkout and compares each source file byte for byte with the appropriate Git object. An exported ZIP contains the measurements and links above, without the Git object database.

These checks cover the recorded paid batches. They cannot establish whether any unrecorded exploratory calls took place. Scripted controls, setup changes, audits and reports stay outside the paid ledger. Older files contain fewer fields. Avoid combining scores from different protocols into an overall win rate.
