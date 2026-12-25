export type BenchmarkRequestBody = {
  scenarioId: string;
};

/**
 * Benchmark runs never accept a client-supplied Code Mode script.
 * Live Mode lets the model discover tools and write the script. Built-in
 * Simulation Mode uses the checked-in scenario script. Edited scripts run
 * only through the explicit sandbox re-run action at POST /api/sandbox.
 */
export function buildBenchmarkRequestBody(scenarioId: string): BenchmarkRequestBody {
  return { scenarioId };
}

export function benchmarkRejectsClientScript(script: unknown): boolean {
  return script !== undefined;
}
