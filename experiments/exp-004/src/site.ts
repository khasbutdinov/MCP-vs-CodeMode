import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { metricKeys } from "../../exp-003/src/v2/grading";
import { summarize, type Study } from "./study";
import { cost, dollars, full } from "./policy";

const read = (p: string) => readFileSync(p, "utf8");
const csv = (rows: unknown[][]) =>
  `${rows
    .map((row) =>
      row
        .map((v) => {
          const s = String(v ?? "");
          return /[,"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
        })
        .join(","),
    )
    .join("\n")}\n`;
export function publish(study: Study, dir: string) {
  const summary = summarize(study);
  mkdirSync(dir, { recursive: true });
  const write = (name: string, v: string) => writeFileSync(`${dir}/${name}`, v);
  const json = (name: string, data: unknown) => write(name, `${JSON.stringify(data, null, 2)}\n`);
  json("study.json", study);
  json("summary.json", summary);
  json(
    "answers.json",
    study.runs.map(({ arm, id, pair, round, answer, evaluation, trace, error }) => ({
      pair,
      round,
      id,
      arm,
      error: error ?? null,
      answer,
      evaluation,
      lastMessage: trace.at(-1)?.assistant ?? null,
    })),
  );
  const attempts: unknown[][] = [
    [
      "kind",
      "pair",
      "round",
      "question",
      "arm",
      "first",
      "match",
      "elapsed_ms",
      "turns",
      "mcp_calls",
      "input_tokens",
      "cached_tokens",
      "cache_write_tokens",
      "output_tokens",
      "estimated_usd",
      "same_traffic_uncached_usd",
      ...metricKeys,
      "error",
      "differences",
    ],
  ];
  const steps: unknown[][] = [
    [
      "kind",
      "pair",
      "round",
      "question",
      "arm",
      "turn",
      "mode",
      "input_tokens",
      "cached_tokens",
      "cache_write_tokens",
      "output_tokens",
      "estimated_usd",
      "model_ms",
      "actions",
      "status",
      "normalized_request_sha256",
    ],
  ];
  for (const [index, r] of study.runs.entries()) {
    const id = [study.kind, r.pair, r.round, r.id, r.arm];
    const totals = [0, 0, 0, 0, 0, 0];
    r.trace.forEach((t, i) => {
      const u = t.request.receipt;
      const values = u ? [u.input, u.read, u.write, u.output, cost(u), full(u)] : [];
      values.forEach((v, j) => {
        totals[j] += v;
      });
      steps.push([
        ...id,
        i + 1,
        t.request.mode,
        u?.input,
        u?.read,
        u?.write,
        u?.output,
        u ? dollars(cost(u)) : null,
        t.elapsedMs,
        t.actions.length,
        t.request.status,
        t.request.digest,
      ]);
    });
    attempts.push([
      ...id,
      index % 2 === 0,
      r.match,
      r.elapsedMs,
      r.trace.length,
      r.trace.flatMap((t) => t.actions).length,
      ...(study.kind !== "control"
        ? [...totals.slice(0, 4), dollars(totals[4]), dollars(totals[5])]
        : Array(6).fill(null)),
      ...metricKeys.map((k) => r.evaluation?.metrics[k]),
      r.error,
      r.differences?.join("|"),
    ]);
  }
  write("runs.csv", csv(attempts));
  write("turns.csv", csv(steps));
  const css =
    [
      ["Manrope", "@fontsource-variable/manrope", "manrope-latin-wght-normal", "200 800"],
      ["Plex", "@fontsource/ibm-plex-mono", "ibm-plex-mono-latin-500-normal", "500"],
    ]
      .map(([face, pkg, file, weight]) => {
        const root = `node_modules/${pkg}`;
        const data = readFileSync(`${root}/files/${file}.woff2`).toString("base64");
        return `/* ${read(`${root}/LICENSE`)} */\n@font-face{font-family:${face};font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
      })
      .join("\n") + read("web/style.css");
  const script = buildSync({
    entryPoints: ["web/app.ts"],
    bundle: true,
    write: false,
    minify: true,
    target: "es2022",
  }).outputFiles[0].text;
  const embed = JSON.stringify({ study, summary }).replaceAll("<", "\\u003c");
  const html = read("web/index.html")
    .replace("/*STYLE*/", () => css)
    .replace('"__DATA__"', () => embed)
    .replace("/*APP*/", () => script);
  write("index.html", html.replace(/[ \t]+$/gm, ""));
  return summary;
}
