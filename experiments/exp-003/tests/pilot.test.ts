import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { catalog, makeSearch } from "../src/catalog";
import { plan, type Study, summarize } from "../src/study";

const pilot: Study = JSON.parse(readFileSync("pilot/study.json", "utf8"));

test("reproduce the paid schedule, summary and every discovery result without model calls", () => {
  assert.equal(pilot.kind, "live");
  assert.deepEqual(pilot.plan, plan);
  assert.deepEqual(summarize(pilot), JSON.parse(readFileSync("pilot/summary.json", "utf8")));
  for (const row of pilot.runs) {
    const tools = catalog(row.size);
    const search = makeSearch(tools);
    for (const action of row.trace.flatMap((turn) => turn.actions)) {
      if (action.name === "discover_tools") {
        assert.ok(action.query);
        assert.deepEqual(search(action.query), action.matches);
      } else {
        assert.ok(tools.some((tool) => tool.name === action.name));
      }
    }
  }
});

test("replay the 24-tool incident query against the smaller catalogs", () => {
  const attempt = pilot.runs.find(
    (r) => r.mode === "dynamic" && r.id === "incident-root-cause" && r.size === 24,
  );
  const query = attempt?.trace[0].actions[0].query;
  assert.ok(query);
  const hits = plan.sizes.map((size) => makeSearch(catalog(size))(query).includes("slack.search_messages"));
  assert.deepEqual(hits, [true, true, false, false, false, false]);
});
