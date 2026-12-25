# Design plan: Code Mode vs Classic MCP

## Direction

Precision technical workbench. Light-first daylight instrument. Cool architectural paper, deep ink type, hairline rules, and two restrained engine colors. The page should read like a runtime profiler printed as a Swiss technical note, then made interactive.

## Color tokens

| Token | Hex | Role |
| --- | --- | --- |
| `--paper` | `#F3F5F7` | Page ground |
| `--ink` | `#14181D` | Primary type, rules that must hold |
| `--mute` | `#3E4A57` | Secondary type, still above 4.5:1 on paper |
| `--rule` | `#C5CED6` | Hairline structure |
| `--classic` | `#1B4F72` | Classic MCP series |
| `--code` | `#0E5C4A` | Code Mode series |

No gradients, no glow, no neon, no cream, no terracotta.

## Type

- UI and headings: Space Grotesk
- Traces, schemas, tabular figures: IBM Plex Mono
- `font-variant-numeric: tabular-nums` on every number
- Scale: 12 / 13 / 15 / 18 / 28 / 40

## Layout

1. Masthead: title, one sentence of purpose, credit, two actions.
2. Scenario index as a ruled list of choices, not four cards.
3. Comparison strip as the single visual anchor: proportional token and round-trip bars.
4. Dual execution columns split by a vertical rule.
5. Sandbox as a full-width workbench under a hairline.
6. Schema inspector as a full-height sheet.

Radius stays at 0 or 2px. Hierarchy comes from type, rules, and space.

## Copy

- Sentence case everywhere.
- Active verbs: Run benchmark, Inspect 32 tool schemas, Re-run in sandbox.
- No tracked all-caps labels.
- No middle-dot glue. Use commas or separate lines.
- Credit: Built by Nayil. AI agents and MCP architecture demo.

## Trace

Each event is a row: kind, title, token badge. Raw JSON stays collapsed until the row is opened.

## Critique before UI code

| AI-slop default | Plan response |
| --- | --- |
| Near-black canvas + mint/amber neon | Light paper and ink only |
| Identical rounded cards | Rules, columns, and one comparison strip |
| All-caps tracked eyebrows | Sentence-case labels |
| Middle-dot meta strings | Commas and line breaks |
| Inter / system fonts | Space Grotesk + IBM Plex Mono |
| Glow shadows and gradients | Flat fills and hairlines |
| Warm cream + clay | Cool paper, steel blue, deep green |
| Raw JSON as the only trace | Structured rows with expandable payload |
| Four equal KPI tiles | One comparison instrument, then the panes |

This plan avoids those defaults. UI work can start.
