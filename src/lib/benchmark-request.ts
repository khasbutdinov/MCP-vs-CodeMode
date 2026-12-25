export type BenchmarkRequestBody = {
  scenarioId: string;
  script?: string;
};

/**
 * Live Mode must let the model discover tools and write the Code Mode script.
 * The sandbox editor is pre-filled with the scenario default, so that text is
 * never a custom override for a benchmark run. Edited scripts run only through
 * the explicit sandbox re-run action.
 */
export function buildBenchmarkRequestBody(scenarioId: string): BenchmarkRequestBody {
  return { scenarioId };
}

export function liveModeIgnoresClientScript(live: boolean, script: string | undefined): string | undefined {
  if (live) return undefined;
  return script;
}
