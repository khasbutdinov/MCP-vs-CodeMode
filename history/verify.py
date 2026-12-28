"""Reconcile EXPERIMENTS.csv with each recorded batch. Standard library, no network."""

import argparse
import csv
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Result revisions, not necessarily the source revisions used during measurement.
BATCHES = [
    (1, "untyped", "06ab081", "history/exp-001-untyped.json", 8),
    (1, "typed", "972f1dd", "history/exp-001-typed.json", 8),
    (1, "ground-truth", "742ecd2", "results.json", 8),
    (2, "original-v1", "2aa8542", "pilot/v1.json", 4),
    (2, "original-v2", "2aa8542", "pilot/v2.json", 4),
    (2, "original-v3", "2aa8542", "pilot/pairs.json", 4),
    (2, "hard-first", "eda13c4", "hard/pilot/pairs.json", 4),
    (2, "hard-repaired", "1f591b4", "hard/rerun/pairs.json", 4),
    (2, "hard-40", "a4fcee7", "hard/turns-40/pairs.json", 4),
    (2, "medium", "60715bc", "medium/pairs.json", 16),
    (3, "pilot", "4151371", "pilot/study.json", 24),
    (3, "v2", "0cb2485", "v2/study.json", 24),
    (4, "pilot", "2fb0aaf", "pilot/study.json", 24),
    (4, "v2", "9147b30", "v2/study.json", 24),
]
METHODS = {
    1: ["Classic", "Code Mode"],
    2: ["Direct MCP", "A2A + MCP"],
    3: ["Static", "Dynamic"],
    4: ["Cache off", "Cache on"],
}


def metrics(exp, run, match=None):
    if exp == 1:
        return [match, run["latencyMs"], run["billedInputTokens"], run["cachedInputTokens"],
                run["billedOutputTokens"], None, None, None, None, None]
    trace = run["trace"]
    if exp == 2:
        usage = [t["usage"] for t in trace if t.get("usage")]
        cached = sum(u["cached"] for u in usage) if usage and all("cached" in u for u in usage) else None
        return [run["match"], run["latencyMs"], run["billedInputTokens"], cached,
                run["billedOutputTokens"], run["modelCalls"], run["mcpCalls"], run["a2aCalls"],
                run.get("error"), " | ".join(run.get("mismatchedFields") or [])]
    if exp == 3:
        u = run["usage"]
        tokens = [u["input"], u["cached"], u["output"]]
    else:
        tokens = [sum(t["request"]["receipt"][k] for t in trace) for k in ("input", "read", "output")]
    calls = sum(a["name"] != "discover_tools" for t in trace for a in t["actions"])
    return [run["match"], run["elapsedMs"], *tokens, len(trace), calls, 0,
            run.get("error"), " | ".join(run.get("differences") or [])]


def batch(exp, series, commit, path, count, check_git):
    path = path if path.startswith("history/") else f"experiments/exp-{exp:03d}/{path}"
    raw = (ROOT / path).read_bytes()
    if check_git:
        original = "results.json" if exp == 1 else path
        subprocess.run(["git", "merge-base", "--is-ancestor", commit, "HEAD"], cwd=ROOT, check=True)
        stored = subprocess.check_output(["git", "show", f"{commit}:{original}"], cwd=ROOT)
        if raw != stored:
            raise ValueError(f"{path} differs from {commit}:{original}")
    data = json.loads(raw)
    if data.get("provider") != "openai" and data.get("kind") != "live":
        raise ValueError(f"Expected a live batch in {path}")
    runs = data["pairs"] if exp == 2 else data["runs"]
    if len(runs) != count * (2 if exp >= 3 else 1):
        raise ValueError(f"Wrong number of attempts in {path}")
    for i in range(count):
        label, agreement = series, None
        if exp <= 2:
            p = runs[i]
            time, task = p["capturedAt"], p["scenarioId"]
            if exp == 1:
                agreement, order, limit = p["answersMatch"], None, None
                a, b = [metrics(exp, p[k], p.get(k + "MatchesGroundTruth")) for k in ("classic", "codeMode")]
            else:
                order, limit = p["order"], data["limits"]["turns"]
                a, b = [metrics(exp, p["measurements"][k]) for k in ("directMcp", "a2aMcp")]
        else:
            first, last = runs[2*i:2*i+2]
            arm, left, right = ("mode", "static", "dynamic") if exp == 3 else ("arm", "off", "on")
            if first["id"] != last["id"] or first["size"] != last["size"]:
                raise ValueError(f"Mismatched pair {i+1} in {path}")
            time, task = first["startedAt"], first["id"]
            order = "AB" if first[arm] == left else "BA"
            limit = data["plan"]["limits"]["turns"]
            if exp == 3:
                label += f'-{first["size"]}-tools'
            methods = {r[arm]: r for r in (first, last)}
            a, b = metrics(exp, methods[left]), metrics(exp, methods[right])
        values = [f"EXP-{exp:03d}", label, commit, i+1, time, task, order, limit,
                  *METHODS[exp], agreement, *a, *b]
        yield ["" if v is None else str(v) for v in values]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--git", action="store_true", help="Also compare sources with their Git revisions")
    parser.add_argument("--csv", action="store_true", help="Print the reconstructed ledger to stdout")
    args = parser.parse_args()
    with (ROOT / "EXPERIMENTS.csv").open(newline="", encoding="utf-8") as f:
        header, *actual = csv.reader(f)
    expected = [row for meta in BATCHES for row in batch(*meta, args.git)]
    if args.csv:
        csv.writer(sys.stdout, lineterminator="\n").writerows([header, *expected])
        return
    if len(actual) != len(expected):
        raise ValueError(f"Found {len(actual)} paid pairs, expected {len(expected)}")
    for i, (x, y) in enumerate(zip(actual, expected), start=2):
        if x != y:
            diffs = [k for k, a, b in zip(header, x, y) if a != b]
            raise ValueError(f"CSV row {i} differs from source in {diffs or 'column count'}")
    for exp in METHODS:
        n = sum(row[0] == f"EXP-{exp:03d}" for row in expected)
        print(f"EXP-{exp:03d} · {sum(b[0] == exp for b in BATCHES)} batches · {n} pairs")
    print(f"Verified {len(BATCHES)} batches, {len(expected)} pairs, {len(expected)*2} attempts.")
    if args.git:
        print("All source files match their result commits in the current branch.")


if __name__ == "__main__":
    main()
