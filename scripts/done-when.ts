/**
 * Automated check for the nine "Done when" steps.
 * Sends each sentence through hearTyped(), the same path the typing box uses when Grok is off.
 *
 * Run: npm run check
 */
import { readFileSync } from "node:fs";
import { EMPTY, type VState } from "../lib/engine.ts";
import type { PriceItem } from "../lib/types.ts";
import { hearTyped, resetLineIds } from "../lib/talk.ts";

const ITEMS = (JSON.parse(readFileSync(new URL("../data/bathroom-items.json", import.meta.url), "utf8")) as { groups: { items: PriceItem[] }[] }).groups.flatMap((g) => g.items);

type Fail = { step: string; detail: string };

const fails: Fail[] = [];
const pass: string[] = [];

function say(state: VState, text: string) {
  return hearTyped(text, state, ITEMS);
}

function line(state: VState, name: string) {
  return state.lines.find((l) => l.name.toLowerCase().includes(name.toLowerCase()));
}

function check(step: string, ok: boolean, detail: string) {
  if (ok) pass.push(step);
  else fails.push({ step, detail });
}

function show(state: VState) {
  return state.lines.map((l) => `${l.name} | ${l.qty ?? "?"} ${l.unit} | $${l.price ?? "?"}${l.options ? " | OPEN" : ""}`).join("\n    ");
}

resetLineIds();
let s: VState = EMPTY;

// 1
let r = say(s, "Master bath. Add another item, traditional shower.");
s = r.state;
check(
  "1",
  s.room === "Master Bath" && line(s, "Traditional shower")?.qty === 1 && line(s, "Traditional shower")?.price === 1500,
  `room=${s.room} lines=\n    ${show(s)}`,
);

// 2
r = say(s, "Add another item, accent wall, forty square feet.");
s = r.state;
check("2", line(s, "Accent wall")?.qty === 40 && line(s, "Accent wall")?.price === 11, show(s));

// 3
r = say(s, "Add another item, vanity cabinet, six feet.");
s = r.state;
r = say(s, "Add two vanity sinks.");
s = r.state;
check(
  "3",
  line(s, "Vanity cabinet")?.qty === 6 && line(s, "Vanity sink")?.qty === 2,
  show(s),
);

// 4
r = say(s, "Add four recessed lights.");
s = r.state;
check("4", line(s, "recessed can light")?.qty === 4, show(s));

// 5
r = say(s, "Add a new exhaust fan.");
s = r.state;
const askedFan = r.question?.need === "price" && /exhaust/i.test(r.question.text);
r = say(s, "Three hundred fifty dollars.");
s = r.state;
check("5", askedFan && line(s, "exhaust vent")?.price === 350, `asked=${askedFan} ${show(s)}`);

// 6
r = say(s, "Add another item, painting. Paint the walls, three hundred square feet, two coats.");
s = r.state;
const askedPaint = r.question?.need === "price" && /paint/i.test(r.question.text);
r = say(s, "Nine hundred dollars.");
s = r.state;
check(
  "6",
  askedPaint && !!line(s, "Paint walls") && line(s, "Paint walls")?.price === 900 && /300/.test(line(s, "Paint walls")?.name ?? "") && /2 coats/.test(line(s, "Paint walls")?.name ?? ""),
  `asked=${askedPaint} ${show(s)}`,
);

// 7
r = say(s, "Change the accent wall to fifty-five.");
s = r.state;
check("7", line(s, "Accent wall")?.qty === 55, show(s));

// 8
r = say(s, "Add a medium dumpster.");
s = r.state;
const hadDumpster = !!line(s, "Medium dumpster");
r = say(s, "Take that off.");
s = r.state;
check("8", hadDumpster && !line(s, "Medium dumpster"), `had=${hadDumpster} ${show(s)}`);

// 9
r = say(s, "Add another item, tile.");
s = r.state;
const askedWhich = r.question?.need === "item";
r = say(s, "Natural stone.");
s = r.state;
const askedSize = r.question?.need === "qty";
const stoneLines = s.lines.filter((l) => /stone|tile/i.test(l.name) && !/shower|accent/i.test(l.name));
r = say(s, "Eighty square feet.");
s = r.state;
const stone = line(s, "Natural stone");
const openTile = s.lines.filter((l) => l.options);
check(
  "9",
  askedWhich && askedSize && stoneLines.length === 1 && stone?.qty === 80 && openTile.length === 0 && s.lines.filter((l) => /Natural stone/.test(l.name)).length === 1,
  `which=${askedWhich} size=${askedSize} stoneLines=${stoneLines.length} open=${openTile.length}\n    ${show(s)}`,
);

// Known weak spots from the handoff
resetLineIds();
let t = EMPTY;
r = say(t, "Add another item, tile, 12 by 24, 60 square feet.");
t = r.state;
check(
  "tile-size",
  t.lines.length === 1 && t.lines[0].itemId === "tile-install-std" && t.lines[0].qty === 60 && !t.lines[0].options,
  show(t),
);

resetLineIds();
t = EMPTY;
r = say(t, "Add another item, traditional shower.");
t = r.state;
r = say(t, "Add another item, tile, 12 by 24, 60 square feet.");
t = r.state;
check(
  "shower-tile-warning",
  t.lines.length === 2 && t.lines.some((l) => l.check === "Shower package already includes tile"),
  show(t),
);

// Found by Claude after the first build
for (const [name, says, want] of [
  ["large-tile", ["Add another item, tile.", "Large tile, 90 square feet."], [["tile-install-large", 90]]],
  ["24x48-tile", ["Add another item, tile, 24 by 48, 100 square feet."], [["tile-install-large", 100]]],
  ["tile-the-floor", ["Tile the floor, natural stone, 80 square feet."], [["tile-stone", 80]]],
  ["tile-size-answer", ["Add another item, tile.", "12 by 24.", "60 square feet."], [["tile-install-std", 60]]],
] as [string, string[], [string, number][]][]) {
  resetLineIds();
  t = EMPTY;
  for (const x of says) t = say(t, x).state;
  check(name, t.lines.length === want.length && want.every(([id, qty], i) => t.lines[i].itemId === id && t.lines[i].qty === qty), show(t));
}
for (const item of ITEMS) {
  resetLineIds();
  t = say(EMPTY, `Add another item, ${item.name}`).state;
  check(`by hand: ${item.name}`, t.lines.length === 1 && t.lines[0].itemId === item.id, show(t));
}

console.log("Done-when check (typed path, built-in matcher)\n");
for (const p of pass) console.log(`  PASS  ${p}`);
for (const f of fails) console.log(`  FAIL  ${f.step}: ${f.detail}`);
console.log(`\n${pass.length} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
