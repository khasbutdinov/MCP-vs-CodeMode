import { readFileSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";
import type { Study, summarize } from "./study";
import { metricKeys } from "./v2/grading";

function read(path: string) {
  return readFileSync(path, "utf8");
}
export function publish(study: Study, summary: ReturnType<typeof summarize>, dir: string) {
  const fonts = [
    ["Manrope", "@fontsource-variable/manrope", "manrope-latin-wght-normal", "200 800"],
    ["Plex", "@fontsource/ibm-plex-mono", "ibm-plex-mono-latin-500-normal", "500"],
  ];
  const css =
    fonts
      .map(([name, pkg, file, weight]) => {
        const root = `node_modules/${pkg}`;
        const data = readFileSync(`${root}/files/${file}.woff2`).toString("base64");
        return `/* ${read(`${root}/LICENSE`)} */\n@font-face{font-family:${name};font-weight:${weight};src:url(data:font/woff2;base64,${data}) format('woff2');font-display:swap}`;
      })
      .join("\n") + read("web/style.css");
  const script = buildSync({
    entryPoints: ["web/app.ts"],
    bundle: true,
    minify: true,
    target: "es2022",
    write: false,
  }).outputFiles[0].text;
  const json = JSON.stringify({ study, summary }).replaceAll("<", "\\u003c");
  const html = read("web/index.html")
    .replace("/* CSS */", () => css)
    .replace('"__DATA__"', () => json)
    .replace("/* APP */", () => script);
  writeFileSync(`${dir}/index.html`, html.replace(/[ \t]+$/gm, ""));
  const v2 = study.plan.version === "v2";
  if (v2) {
    const answers = study.runs.map((r, index) => ({
      pair: 1 + Math.floor(index / 2),
      size: r.size,
      id: r.id,
      mode: r.mode,
      answer: r.answer,
      error: r.error ?? null,
      lastMessage: r.trace.at(-1)?.assistant ?? null,
      metrics: r.evaluation?.metrics,
      diagnostics: r.evaluation?.diagnostics,
      differences: r.differences,
    }));
    writeFileSync(`${dir}/answers.json`, `${JSON.stringify(answers, null, 2)}\n`);
  }
  const csv = [
    "kind,started_at,tools,question,arm,match,turns,searches,mcp_calls,input_tokens,output_tokens,elapsed_ms,error,differing_fields" +
      (v2
        ? ",tool_selection,data_completeness,calculation,final_answer,legacy_match,cached_input_tokens,tool_errors"
        : ""),
  ];
  for (const r of study.runs) {
    const tokens = r.usage ?? r.proxy;
    const actions = r.trace.flatMap((t) => t.actions);
    const searches = actions.filter((a) => a.name === "discover_tools").length;
    csv.push(
      [
        study.kind,
        r.startedAt,
        r.size,
        r.id,
        r.mode,
        r.match,
        r.trace.length,
        searches,
        actions.length - searches,
        tokens?.input,
        tokens?.output,
        r.elapsedMs,
        r.error,
        r.differences?.join("|"),
        ...(v2
          ? [
              ...metricKeys.map((k) => r.evaluation?.metrics[k]),
              r.evaluation?.legacy,
              tokens?.cached,
              actions.filter((a) => a.error).length,
            ]
          : []),
      ].join(","),
    );
  }
  writeFileSync(`${dir}/runs.csv`, `${csv.join("\n")}\n`);
}
