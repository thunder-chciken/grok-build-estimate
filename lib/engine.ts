import type { PriceItem, Trade, Unit } from "./types.ts";

/**
 * VOICE TEST (separate from the real estimates). Turns what was said into lines on a test estimate.
 *
 * Whoever does the understanding (Grok, or the built-in matcher in match.ts) only hands back Commands.
 * applyCommands() decides what really happens, so the same rules always hold:
 *  - items come from the Price Book, or are added as a custom item with a price the person says
 *  - a price is only taken from speech when that number was actually said
 *  - anything missing (size, price, which item) is asked for, one question at a time
 */

export type VLine = {
  id: string;
  room: string;
  trade: Trade;
  itemId?: string;
  name: string;
  unit: Unit;
  qty: number | null;
  /** Our price per unit, before the contractor fee. */
  price: number | null;
  taxable: boolean;
  /** More than one item could fit: pick one of these. */
  options?: string[];
  /** Size, price and coats said before the item was picked. */
  held?: Command & { text: string };
  /** Something to double-check, shown on the line. */
  check?: string;
};

export type VState = { room: string; lines: VLine[]; lastId?: string };
export const EMPTY: VState = { room: "", lines: [] };

export type Command = {
  action: "add" | "change" | "remove" | "room";
  /** Price Book item. */
  itemId?: string | null;
  /** Several items fit equally well. */
  options?: string[] | null;
  /** The line to change or remove. */
  lineId?: string | null;
  /** Name for work that isn't in the Price Book, or the room's name. */
  name?: string | null;
  trade?: string | null;
  qty?: number | null;
  unit?: string | null;
  price?: number | null;
  /** The price was for the whole thing, not per foot. */
  priceIsTotal?: boolean | null;
  coats?: number | null;
};

export type Question = { lineId: string; need: "item" | "qty" | "price"; text: string };

const MEASURED: Unit[] = ["sq ft", "sq yd", "lin ft"];
const ONE: Unit[] = ["job", "allowance", "room"];

const unitWords: Record<Unit, string> = {
  each: "", "sq ft": "square feet", "sq yd": "square yards", "lin ft": "feet", hour: "hours", day: "days", room: "rooms", job: "", allowance: "",
};
const perWords: Record<Unit, string> = {
  each: "each", "sq ft": "per square foot", "sq yd": "per square yard", "lin ft": "per foot", hour: "per hour", day: "per day", room: "per room", job: "for the job", allowance: "total",
};

/** The next thing to ask, most recent item first so the question matches what was just said. */
export function nextQuestion(s: VState): Question | null {
  const open = (l: VLine) => l.options || l.qty === null || l.price === null;
  const l = s.lines.find((x) => x.id === s.lastId && open(x)) ?? [...s.lines].reverse().find(open);
  if (!l) return null;
  if (l.options) return { lineId: l.id, need: "item", text: `${l.name}: which one?` };
  if (l.qty === null) return { lineId: l.id, need: "qty", text: `${l.name}: how many${unitWords[l.unit] ? ` ${unitWords[l.unit]}` : ""}?` };
  return { lineId: l.id, need: "price", text: `${l.name}: what's your price ${perWords[l.unit]}?` };
}

/* ---------- Numbers ---------- */

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};

/** "one hundred and twenty five and a half" -> "125.5", "$1,200" -> "$1200", "ten by twelve" -> "10 by 12". */
export function digits(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?=[a-z])/g, "$1 ")
    .match(/\$?\d+(?:\.\d+)?|[a-z']+(?:-[a-z']+)*|[^\sa-z\d]/g) ?? [];
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const first = words[i];
    const starts = first in SMALL || ((first === "a" || first === "one") && words[i + 1] === "hundred");
    if (!starts) {
      // "12 hundred", "2 thousand"
      if (/^\$?\d/.test(first) && (words[i + 1] === "hundred" || words[i + 1] === "thousand")) {
        const n = Number(first.replace("$", "")) * (words[i + 1] === "hundred" ? 100 : 1000);
        out.push((first[0] === "$" ? "$" : "") + n);
        i += 2;
      } else {
        out.push(first);
        i++;
      }
      continue;
    }
    let total = 0;
    let cur = 0;
    let prev = Infinity;
    while (i < words.length) {
      const w = words[i];
      if (w in SMALL) {
        const n = SMALL[w];
        // "three fifty" and "four five" are separate numbers; "fifty five" is one.
        if (prev !== Infinity && !(prev >= 20 && prev < 100 && prev % 10 === 0 && n < 10 && n > 0) && prev !== 100) break;
        cur += n;
        prev = n;
      } else if (w === "a" && words[i + 1] === "hundred") {
        cur = 1;
      } else if (w === "hundred") {
        cur = (cur || 1) * 100;
        prev = 100;
      } else if (w === "thousand") {
        total += (cur || 1) * 1000;
        cur = 0;
        prev = 100;
      } else if (w === "and" && prev === 100 && words[i + 1] in SMALL) {
        // "one hundred and twenty"
      } else break;
      i++;
    }
    out.push(String(total + cur));
  }
  return out
    .join(" ")
    .replace(/(\d+) and a half\b/g, (_, n) => String(Number(n) + 0.5))
    .replace(/(\d+) point (\d+)/g, "$1.$2")
    .replace(/\s+([.,;:?!])/g, "$1")
    .replace(/\$ (\d)/g, "$$$1")
    .replace(/\b(?:a|1) dollar (?:and )?(\d\d)\b(?! ?(?:sq|f|lin|y))/g, "$$1.$1")
    .replace(/\b(\d+) dollars (?:and )?(\d\d)\b(?! ?(?:sq|f|lin|y))/g, "$$$1.$2");
}

const numbersIn = (text: string) => [...digits(text).matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
const near = (a: number, b: number) => Math.abs(a - b) < 0.011;

/** True when the number was said, or is simple math on what was said (10 by 12, or 45 plus 20). */
function wasSaid(n: number, text: string): boolean {
  const ns = numbersIn(text);
  if (ns.some((x) => near(x, n))) return true;
  // "three fifty": 350 or 3.50
  if (ns.some((a, i) => a < 100 && ns[i + 1] >= 10 && ns[i + 1] < 100 && (near(a * 100 + ns[i + 1], n) || near(a + ns[i + 1] / 100, n)))) return true;
  for (let a = 0; a < ns.length; a++) for (let b = a + 1; b < ns.length; b++) if (near(ns[a] * ns[b], n) || near(ns[a] + ns[b], n)) return true;
  const areas = [...digits(text).matchAll(/(\d+(?:\.\d+)?)\s*(?:x|by|times|×)\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]) * Number(m[2]));
  return areas.length > 1 && near(areas.reduce((x, y) => x + y, 0), n);
}

/* ---------- Commands ---------- */

const num = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null);
const UNIT_SET = new Set<string>(["each", "sq ft", "sq yd", "lin ft", "hour", "day", "room", "job", "allowance"]);

function setItem(l: VLine, item: PriceItem) {
  l.itemId = item.id;
  l.name = item.name;
  l.trade = item.trade;
  l.unit = item.unit;
  l.taxable = item.taxable;
  l.price = item.unitPrice > 0 ? item.unitPrice : null;
  delete l.options;
}

/** Sets the item on a line that was waiting for a choice, then uses what was already said about it. */
function choose(l: VLine, item: PriceItem) {
  const held = l.held;
  delete l.held;
  delete l.check;
  setItem(l, item);
  l.qty = ONE.includes(item.unit) ? 1 : null;
  if (held) fill(l, held, item, held.text);
}

function fill(l: VLine, c: Command, item: PriceItem | undefined, text: string) {
  const qty = num(c.qty);
  if (qty !== null && qty > 0 && !l.options) {
    const said = c.unit && UNIT_SET.has(c.unit) ? (c.unit as Unit) : null;
    if (said === "sq ft" && l.unit === "sq yd") {
      l.qty = Math.round((qty / 9) * 100) / 100;
      l.check = `${qty} sq ft is ${l.qty} sq yd`;
    } else if (said && said !== l.unit && MEASURED.includes(said) && MEASURED.includes(l.unit)) {
      l.qty = null; // heard square feet for something priced by the foot: ask again
      l.check = `Priced by the ${l.unit}, heard ${said}`;
    } else if (said && MEASURED.includes(said) && ONE.includes(l.unit)) {
      l.qty = 1; // priced by the job: keep the size in the name
      l.name = `${l.name.replace(/ \([\d.]+ [a-z ]+\)$/, "")} (${qty} ${said})`;
    } else {
      l.qty = qty;
      delete l.check;
    }
    if (l.qty !== null && !wasSaid(qty, text) && qty !== 1) l.check = "Check this number";
  }

  const coats = num(c.coats);
  if (coats && l.trade === "Painting" && !l.options) {
    const has = /\((\d+) coats?\)/.exec(l.name);
    if (!has || Number(has[1]) !== coats) {
      // The Price Book price is for a different number of coats, so it can't be used.
      l.name = `${l.name.replace(/ \(\d+ coats?\)/, "")} (${coats} coat${coats === 1 ? "" : "s"})`;
      l.price = null;
      if (item?.unitPrice) l.check = `The Price Book has ${item.name} at $${item.unitPrice}`;
    }
  }

  const price = num(c.price);
  if (price !== null && !l.options && wasSaid(price, text)) {
    if (c.priceIsTotal && l.qty && !ONE.includes(l.unit)) {
      l.name = `${l.name} (${l.qty} ${l.unit})`;
      l.unit = "job";
      l.qty = 1;
    }
    l.price = price;
  }
}

/** Runs the commands on the test estimate. Anything that isn't valid is skipped and reported in notes. */
export function applyCommands(s: VState, commands: Command[], items: PriceItem[], text: string, newId: () => string): { state: VState; notes: string[] } {
  const byId = new Map(items.map((i) => [i.id, i]));
  const next: VState = { ...s, lines: s.lines.map((l) => ({ ...l })) };
  const notes: string[] = [];

  for (const c of commands.slice(0, 30)) {
    const item = c.itemId ? byId.get(c.itemId) : undefined;
    const options = (c.options ?? []).filter((id) => byId.has(id));

    if (c.action === "room") {
      if (c.name?.trim()) next.room = c.name.trim().slice(0, 60);
      continue;
    }

    if (c.action === "remove") {
      const id = c.lineId ?? next.lastId;
      const gone = next.lines.find((l) => l.id === id);
      if (!gone) notes.push("I couldn't tell which item to take off.");
      else {
        next.lines = next.lines.filter((l) => l !== gone);
        next.lastId = next.lines.at(-1)?.id;
        notes.push(`Took off ${gone.name}.`);
      }
      continue;
    }

    if (c.action === "change") {
      const l = next.lines.find((x) => x.id === (c.lineId ?? next.lastId));
      if (!l) {
        notes.push("I couldn't tell which item to change.");
        continue;
      }
      if (item && item.id !== l.itemId) {
        if (l.options) choose(l, item);
        else {
          const keep = l.unit === item.unit ? l.qty : null;
          setItem(l, item);
          l.qty = keep ?? (ONE.includes(item.unit) ? 1 : null);
          delete l.check;
        }
      }
      fill(l, c, item ?? (l.itemId ? byId.get(l.itemId) : undefined), text);
      next.lastId = l.id;
      continue;
    }

    // add
    const l: VLine = { id: newId(), room: next.room, trade: "Other", name: "", unit: "job", qty: null, price: null, taxable: false };
    if (item) setItem(l, item);
    else if (options.length) {
      l.options = options;
      const trades = new Set(options.map((id) => byId.get(id)!.trade));
      l.trade = byId.get(options[0])!.trade;
      l.name = c.name?.trim().slice(0, 80) || (trades.size === 1 ? l.trade : "That item");
    } else if (c.name?.trim()) {
      l.name = c.name.trim().slice(0, 80);
      l.unit = c.unit && UNIT_SET.has(c.unit) ? (c.unit as Unit) : "job";
      l.trade = (items.find((i) => i.trade === c.trade)?.trade ?? "Other") as Trade;
      l.check = "Not in the Price Book";
    } else {
      notes.push("I didn't catch which item that was.");
      continue;
    }
    if (!l.options && ONE.includes(l.unit)) l.qty = 1;
    const check = l.check;
    if (l.options) l.held = { ...c, text };
    else fill(l, c, item, text);
    if (check && !l.check) l.check = check;
    next.lines.push(l);
    next.lastId = l.id;
  }
  warnShowerTile(next);
  return { state: next, notes };
}

const SHOWER_PACKAGES = new Set(["tile-tub-surround", "tile-shower-traditional", "tile-shower-zero-entry"]);
const SHOWER_TILE = new Set(["tile-install-std", "tile-install-large", "tile-stone"]);
const TILE_IN_PACKAGE = "Shower package already includes tile";

/** Rule 5: warn, do not block, when tile is added on top of a shower or tub package. */
export function warnShowerTile(s: VState) {
  const hasPackage = s.lines.some((l) => l.itemId && SHOWER_PACKAGES.has(l.itemId));
  for (const l of s.lines) {
    if (l.itemId && SHOWER_TILE.has(l.itemId)) {
      if (hasPackage) l.check = TILE_IN_PACKAGE;
      else if (l.check === TILE_IN_PACKAGE) delete l.check;
    }
  }
}

/** A choice button, or an edit typed on a line. */
export function pickItem(s: VState, lineId: string, item: PriceItem): VState {
  const next: VState = {
    ...s,
    lastId: lineId,
    lines: s.lines.map((l) => {
      if (l.id !== lineId) return l;
      const n = { ...l };
      choose(n, item);
      return n;
    }),
  };
  warnShowerTile(next);
  return next;
}

/** None of the choices: keep it as a custom item, priced for the job. */
export function pickCustom(s: VState, lineId: string): VState {
  const next: VState = {
    ...s,
    lastId: lineId,
    lines: s.lines.map((l) => {
      if (l.id !== lineId) return l;
      const { held, ...rest } = l;
      const n: VLine = { ...rest, unit: "job", qty: 1, price: null, check: "Not in the Price Book" };
      delete n.options;
      if (held) fill(n, held, undefined, held.text);
      return n;
    }),
  };
  warnShowerTile(next);
  return next;
}
