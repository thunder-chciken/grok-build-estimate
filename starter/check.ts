/** Run: node --experimental-strip-types starter/check.ts   (Node 22+). Says each script out loud to the matcher and prints the list it builds. */
import { readFileSync } from "node:fs";
import type { PriceItem } from "./types.ts";
import { applyCommands, nextQuestion, EMPTY, type VLine, type VState } from "./engine.ts";
import { understand } from "./match.ts";

const book = JSON.parse(readFileSync(new URL("../data/bathroom-items.json", import.meta.url), "utf8")) as { groups: { items: PriceItem[] }[] };
const items = book.groups.flatMap((g) => g.items);
let n = 0;
const show = (l: VLine) => `${l.options ? `[pick 1 of ${l.options.length}] ` : ""}${l.name} | ${l.qty ?? "?"} ${l.unit} | $${l.price ?? "?"}${l.check ? ` | CHECK: ${l.check}` : ""}`;

const scripts = [
  ["Master bath. Add another item, traditional shower.", "Add another item, tile, 12 by 24, 60 square feet."],
  ["Add another item, accent wall, 40 square feet"],
  ["Add another item, vanity cabinet, 6 feet", "add vanity top, 12 square feet", "add two vanity sinks"],
  ["Remove and reset the toilet", "add four recessed lights"],
  ["Add a new exhaust fan", "350 dollars"],
  ["Add another item, painting. Paint the walls, 300 square feet, two coats.", "900 dollars"],
  ["Add another item, tile", "natural stone", "80 square feet"],
  ["Add accent wall 40 square feet", "change that to 55", "add a medium dumpster", "take that off"],
  ["Add another item, towel warmer, 400 dollars"],
  ["Add heated floors"],
];
for (const says of scripts) {
  let s: VState = EMPTY;
  const notes: string[] = [];
  for (const t of says) {
    const r = applyCommands(s, understand(t, s, items), items, t, () => `L${++n}`);
    s = r.state;
    notes.push(...r.notes);
  }
  console.log(`\n> ${says.join("  |  ")}${s.room ? `   (room: ${s.room})` : ""}`);
  s.lines.forEach((l) => console.log(`    ${show(l)}`));
  const q = nextQuestion(s);
  if (q) console.log(`    ASKS: ${q.text}`);
  if (notes.length) console.log(`    NOTES: ${notes.join(" ")}`);
}
