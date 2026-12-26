export type Namespace = "github" | "linear" | "stripe" | "slack" | "telemetry";

export type JsonSchema = {
  type: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
  enum?: Array<string | number>;
  additionalProperties?: boolean;
  default?: unknown;
};

export type ToolDefinition = {
  name: string;
  namespace: Namespace;
  description: string;
  /** Domain keywords used only by discover_tools ranking. Not part of Classic MCP schemas. */
  tags: string[];
  inputSchema: JsonSchema;
};

export type ToolCallResult = {
  ok: true;
  data: unknown;
} | {
  ok: false;
  error: string;
};

export type ScenarioId =
  | "q4-churn-refund-audit"
  | "pr-velocity-stale-triage"
  | "incident-root-cause"
  | "enterprise-health-scoring";

export type Scenario = {
  id: ScenarioId;
  title: string;
  question: string;
  systems: string[];
  discoverQuery: string;
  classicSummary: string;
  codeModeSummary: string;
};

export type TokenBreakdown = {
  schemas: number;
  intermediate: number;
  output: number;
  total: number;
};

export type EngineId = "classic" | "codemode";

export type EngineMetrics = {
  engine: EngineId;
  roundTrips: number;
  toolCalls: number;
  tokens: TokenBreakdown;
  billedInputTokens: number;
  billedOutputTokens: number;
  latencyMs: number;
  modeledLlmMs: number;
  measuredExecMs: number;
  estimatedCostUsd: number;
  estimatedCostUsdCached: number;
  pricingModel: string;
  cachedInputTokens: number;
  contextWindowTokens: number;
  contextFillPct: number;
};

export type ComparisonMetrics = {
  tokensSavedPct: number;
  classicRoundTrips: number;
  codeModeRoundTrips: number;
  classicLatencyMs: number;
  codeModeLatencyMs: number;
  classicCostPerThousandUsd: number;
  codeModeCostPerThousandUsd: number;
  classicCostPerThousandUsdCached: number;
  codeModeCostPerThousandUsdCached: number;
  pricingModel: string;
  answersMatch: boolean;
  classicMatchesGroundTruth: boolean;
  codeModeMatchesGroundTruth: boolean;
};

export type StreamEvent =
  | { type: "run_started"; scenarioId: ScenarioId; mode: "builtin" | "live"; startedAt: string }
  | { type: "engine_started"; engine: EngineId }
  | {
      type: "schemas_loaded";
      engine: EngineId;
      toolCount: number;
      tokens: number;
      contextFillPct: number;
      preview: string;
    }
  | {
      type: "discover";
      engine: EngineId;
      query: string;
      tools: Array<{ name: string; stub: string; tokens: number }>;
      tokens: number;
      contextFillPct: number;
    }
  | {
      type: "llm_round";
      engine: EngineId;
      round: number;
      purpose: string;
      inputTokens: number;
      outputTokens: number;
      contextFillPct: number;
    }
  | {
      type: "tool_call";
      engine: EngineId;
      round: number;
      name: string;
      args: unknown;
      callTokens: number;
    }
  | {
      type: "tool_result";
      engine: EngineId;
      round: number;
      name: string;
      resultTokens: number;
      preview: string;
      contextTokens: number;
      contextFillPct: number;
    }
  | {
      type: "sandbox_start";
      engine: EngineId;
      scriptPreview: string;
    }
  | {
      type: "sandbox_log";
      engine: EngineId;
      line: string;
    }
  | {
      type: "sandbox_done";
      engine: EngineId;
      latencyMs: number;
      resultTokens: number;
    }
  | {
      type: "sandbox_error";
      engine: EngineId;
      error: string;
      repairRound: number;
    }
  | {
      type: "engine_final";
      engine: EngineId;
      result: unknown;
      metrics: EngineMetrics;
    }
  | { type: "engine_error"; engine: EngineId; error: string }
  | {
      type: "run_complete";
      comparison: ComparisonMetrics;
      classic: EngineMetrics | null;
      codeMode: EngineMetrics | null;
      classicResult: unknown;
      codeModeResult: unknown;
      script: string;
    }
  | { type: "run_error"; error: string };

export type SandboxRunResult = {
  ok: boolean;
  result: unknown;
  stdout: string[];
  error?: string;
  latencyMs: number;
  timedOut: boolean;
};

export type LiveLlmConfig = {
  provider: "openai" | "anthropic";
  apiKey: string;
};
