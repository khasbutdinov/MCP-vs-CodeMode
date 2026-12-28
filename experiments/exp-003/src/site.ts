import { readFileSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";
import type { Study, summarize } from "./study";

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
  writeFileSync(`${dir}/index.html`, html);
  const csv = [
    "kind,started_at,tools,question,arm,match,turns,searches,mcp_calls,input_tokens,output_tokens,elapsed_ms,error,differing_fields",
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
      ].join(","),
    );
  }
  writeFileSync(`${dir}/runs.csv`, `${csv.join("\n")}\n`);
}
