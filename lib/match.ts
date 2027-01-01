import type { PriceItem, Trade } from "./types.ts";
import { digits, nextQuestion, type Command, type VLine, type VState } from "./engine.ts";

/**
 * VOICE TEST: the built-in matcher. Used until the Grok key is added, and as a backup when Grok can't be
 * reached. It handles the plain "add another item, flooring, LVP, 180 square feet" way of talking.
 */

/** Words people say -> the word the Price Book uses. Applied to both sides, longest first. */
const SAY: [RegExp, string][] = [
  [/\bluxury vinyl( plank)?\b|\bvinyl plank\b|\bl v p\b/g, "lvp"],
  [/\bupper cabinets?\b|\buppers\b|\bwall cabinets?\b/g, "upper cabinet"],
  [/\bbase cabinets?\b|\blowers\b|\blower cabinets?\b/g, "base cabinet"],
  [/\bcounter ?tops?\b|\bcounters?\b/g, "countertop"],
  [/\bback ?splash\b/g, "backsplash"],
  [/\bcan lights?\b|\brecessed (can )?lights?\b|\brecessed cans?\b|\bcans\b/g, "recessed can light"],
  [/\bgfcis?\b|\bgfi\b|\bplugs?\b|\breceptacles?\b/g, "gfci outlet"],
  [/\bsheet ?rock\b/g, "drywall"],
  [/\bfridge\b/g, "refrigerator"],
  [/\bcommode\b/g, "toilet"],
  [/\bhardie ?backer\b|\bhardie board\b/g, "hardiebacker"],
  [/\bbase ?boards?\b/g, "baseboard"],
  [/\bre ?glaze\b/g, "re-glaze"],
  [/\b(tear|rip|take|pull)(ing)? out\b|\bdemolish\b|\btear ?out\b/g, "demo"],
  [/\bgutt?ing\b/g, "gut"],
  [/\bice ?maker\b/g, "ice maker"],
  [/\bdish ?washer\b/g, "dishwasher"],
  [/\bcurbless\b|\b(?:zero|0)[- ]entry\b/g, "zero-entry"],
  [/\bpower ?wash(ing)?\b|\bpressure washing\b/g, "pressure wash"],
  [/\bexhaust fans?\b|\bbath(room)? fans?\b/g, "exhaust vent"],
  [/\bnatural stone\b|\bmarble\b/g, "natural stone"],
  [/\baccent wall\b/g, "accent wall"],
  [/\brange hood\b|\bvent hood\b/g, "range hood"],
  [/\bcrown\b(?! mold)/g, "crown molding"],
  [/\bstove\b/g, "range"],
  [/\b(quartz|granite|laminate) tops?\b/g, "$1 countertop"],
  [/\bunder[- ]?cabinet\b/g, "undercabinet"],
  [/\b2 (men|guys|man)\b/g, "twomen"],
  [/\b(move|moving|relocating) (a |an |the )?vent\b/g, "relocate vent"],
  [/\bremov(e|ing)\b/g, "demo"],
];

const TRADE_WORDS: [RegExp, Trade][] = [
  [/\bpaint(ing)?\b/, "Painting"],
  [/\bplumbing\b/, "Plumbing"],
  [/\belectric(al)?\b/, "Electrical"],
  [/\bfloor(s|ing)?\b/, "Flooring"],
  [/\btil(e|es|ing)\b/, "Tile"],
  [/\bcabinets?\b|\bcabinetry\b|\bcountertop\b/, "Cabinets & Countertops"],
  [/\bdemo(lition)?\b/, "Demolition"],
  [/\bframing\b|\bcarpentry\b/, "Framing & Carpentry"],
  [/\bdrywall\b|\binsulation\b/, "Insulation & Drywall"],
  [/\bfixtures?\b|\bappliances?\b/, "Fixtures & Hardware"],
  [/\bdoors?\b|\btrim\b|\bwindows?\b/, "Doors, Trim & Windows"],
  [/\bexterior\b|\boutside\b/, "Exterior"],
  [/\bclean ?up\b|\bdisposal\b/, "Cleanup & Disposal"],
  [/\bpermits?\b/, "Permits & Fees"],
  [/\bhvac\b|\bheat and air\b/, "HVAC"],
];

const STOP = new Set(
  ("a an the of for to and or in on at is it its it's this that these those i i'm im we we're were going gonna want wants need needs do doing put putting add another item items new " +
    "some with please okay ok so then also next now be will would like let's lets have has my our about around get getting there here all out up by s job per dollars dollar bucks feet foot ft square " +
    "sq linear lin yards yard hours hour each coats coat change make delete number work total").split(" "),
);

const normal = (t: string) => SAY.reduce((s, [re, to]) => s.replace(re, (m, a) => to.replace("$1", a) + (/[^s]s$/.test(m) && !to.endsWith("s") ? "s" : "")), t.toLowerCase());
const stem = (w: string) => (/(ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 4 && w.endsWith("ing") ? w.slice(0, -3).replace(/^til$/, "tile") : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
const words = (t: string) => (normal(t).match(/[a-z][a-z'-]*|\d+x\d+|20a/g) ?? []).filter((w) => !STOP.has(w)).map(stem).filter((w) => w.length > 1);

const WEAK = new Set(["install", "installed", "new"]);

type Entry = { item: PriceItem; main: Set<string>; extra: Set<string> };

function index(items: PriceItem[]) {
  const list: Entry[] = items.map((item) => {
    const paren = item.name.match(/\(([^)]*)\)/)?.[1] ?? "";
    const main = new Set(words(item.name.replace(/\([^)]*\)/g, " ")));
    return { item, main, extra: new Set([...words(paren), ...words(item.trade)].filter((w) => !main.has(w))) };
  });
  const count = new Map<string, number>();
  for (const e of list) for (const w of e.main) count.set(w, (count.get(w) ?? 0) + 1);
  // "install" is on half the list, and a word nobody knows counts against a match ("pot rack" isn't a pot filler).
  const weight = (w: string) => (WEAK.has(w) ? 0.4 : count.has(w) ? Math.log(1 + list.length / count.get(w)!) : 3);
  return { list, weight, knows: (w: string) => count.has(w) && !WEAK.has(w) };
}

type Facts = { qty: number | null; unit: string | null; price: number | null; priceIsTotal: boolean; coats: number | null; rest: string };

/** Pulls sizes, prices and coats out of a phrase; what's left is the item. Expects digits() text. */
function facts(t: string, pair: "cents" | "hundreds" = "hundreds", moreNumbers = false): Facts {
  const f: Facts = { qty: null, unit: null, price: null, priceIsTotal: false, coats: null, rest: t };
  const take = (re: RegExp, on: (m: RegExpMatchArray) => void) => {
    const m = f.rest.match(re);
    if (m) {
      on(m);
      f.rest = f.rest.replace(m[0], " ");
    }
  };
  // Tile sizes are part of the item's name, not a quantity.
  const size = /\b(6|8|12|16|18|24|48)\s*(?:x|by|×)\s*(6|8|12|16|18|24|36|48)\b/;
  const tileTalk = /\btile|porcelain|ceramic/.test(f.rest) || moreNumbers;
  if (tileTalk && size.test(f.rest)) f.rest = f.rest.replace(size, "$1x$2");
  // "three fifty" and "one eighty"
  f.rest = f.rest.replace(/(?<![\d.$])\b(\d{1,2}) (\d{2})\b(?![.\d])/g, (_, a, b) => (pair === "cents" ? `${a}.${b}` : `${a}${b}`));
  take(/(\d+(?:\.\d+)?) ?coats?\b/, (m) => (f.coats = Number(m[1])));
  take(/(?:\$(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?) ?(?:dollars?|bucks))(?: and (\d+) cents)?( ?(?:a|an|per|each)\b(?: (?:square foot|square feet|sq ft|foot|linear foot|hour|yard|square yard|one))?)?( total| for (?:the )?(?:whole|all|everything|job)[a-z ]*)?/, (m) => {
    f.price = Number(m[1] ?? m[2]) + (m[3] ? Number(m[3]) / 100 : 0);
    f.priceIsTotal = !!m[5];
  });
  const unitOf = (u: string) => (/yard|yd/.test(u) ? "sq yd" : /sq/.test(u) ? "sq ft" : /hour|hr/.test(u) ? "hour" : /day/.test(u) ? "day" : "lin ft");
  const U = "(square feet|square foot|sq\\.? ?ft|square yards?|sq\\.? ?yds?|yards?|linear feet|linear foot|lineal feet|lin\\.? ?ft|feet|foot|ft|hours?|hrs?|days?)\\b";
  const AREA = /(\d+(?:\.\d+)?)(?: feet| foot| ft)? ?(?:x|by|times|×) ?(\d+(?:\.\d+)?)/;
  const area = f.rest.match(new RegExp(AREA.source + `(?: ?${U})?`));
  const tileSize = f.rest.match(/\b(\d+)x(\d+)\b/);
  if (area && !(tileSize && area[0].includes(tileSize[0]))) {
    f.qty = Math.round(Number(area[1]) * Number(area[2]) * 100) / 100;
    f.unit = "sq ft";
    f.rest = f.rest.replace(area[0], " ");
  } else {
    take(new RegExp(`(\\d+(?:\\.\\d+)?) ?${U}`), (m) => {
      f.qty = Number(m[1]);
      f.unit = unitOf(m[2]);
    });
    if (f.qty === null) take(/(?<![\dx$.])\b(\d+(?:\.\d+)?)\b(?!x\d|a\b)/, (m) => (f.qty = Number(m[1])));
  }
  return f;
}

const MEASURED = ["sq ft", "sq yd", "lin ft"];

type Ranked = { e: Entry; score: number }[];

function rank(ix: ReturnType<typeof index>, said: string, f: Pick<Facts, "unit">, hint: Trade | null, only?: Set<string>): Ranked {
  const w = [...new Set(words(said))];
  if (!w.some(ix.knows)) return [];
  const demo = w.includes("demo");
  const inTrade = new Set(ix.list.filter((e) => e.item.trade === hint).flatMap((e) => [...e.extra]));
  const all = w.filter((x) => !inTrade.has(x) || ix.knows(x)).reduce((n, x) => n + ix.weight(x), 0);
  return ix.list
    .filter((e) => !only || only.has(e.item.id))
    .map((e) => {
      const hit = w.filter((x) => e.main.has(x));
      if (!hit.some(ix.knows)) return { e, score: 0 };
      const got = hit.reduce((n, x) => n + ix.weight(x), 0);
      const size = [...e.main].reduce((n, x) => n + ix.weight(x), 0);
      let score = (got / all) * 0.62 + (got / size) * 0.38;
      score += w.filter((x) => e.extra.has(x)).length * 0.04;
      if (hint && e.item.trade === hint) score += 0.12;
      const tileDim = said.match(/\b(\d+)x(\d+)\b/);
      if (tileDim) {
        const a = Number(tileDim[1]);
        const b = Number(tileDim[2]);
        const smaller = !/\blarger\b/.test(said) && Math.max(a, b) <= 24 && Math.min(a, b) <= 12;
        if (e.item.id === "tile-install-std" && smaller) score += 0.45;
        if (e.item.id === "tile-install-large" && !smaller) score += 0.45;
        if (e.main.has(`${a}x${b}`) || e.extra.has(`${a}x${b}`)) score += 0.2;
      }
      // Tear-out is only meant when it's said: "LVP, 180 feet" is an install.
      if (!demo && hint !== "Demolition" && e.main.has("demo")) score -= 0.3;
      if (f.unit) {
        const u = e.item.unit;
        if (u === f.unit || (f.unit === "sq ft" && u === "sq yd")) score += 0.1;
        else if (MEASURED.includes(f.unit) && MEASURED.includes(u)) score -= 0.06;
        else score -= 0.1;
      }
      return { e, score };
    })
    .filter((x) => x.score > 0.3)
    .sort((a, b) => b.score - a.score);
}

const sameWords = (a: Entry, b: Entry) => a.main.size === b.main.size && [...a.main].every((x) => b.main.has(x));

/** Items too close to call. A priced-by-the-job twin of a priced item ("Paint walls") isn't a real choice. */
function close(list: Ranked): Ranked {
  const near = list.filter((x) => list[0].score - x.score < 0.05);
  const priced = near.filter((x) => x.e.item.unitPrice > 0);
  return near.filter((x) => x.e.item.unitPrice > 0 || !priced.some((p) => p.e.item.trade === x.e.item.trade && sameWords(p.e, x.e)));
}

const ROOM = /\b((?:master|main|hall|guest|kids|upstairs|downstairs|half|primary|front|back|second|first) )?(kitchen|bath(?:room)?|bedroom|living room|dining room|laundry(?: room)?|garage|basement|hallway|office|den|closet|exterior|entry(?:way)?)\b/;
const JOB = /\b(full gut|gut|same layout|remodel|refresh)\b/;
const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** "Kitchen, full gut" or "now the master bath": a heading, not an item. */
function roomCommand(piece: string): string | null {
  const m = piece.match(ROOM);
  if (!m) return null;
  const left = words(piece.replace(m[0], " ").replace(JOB, " ").replace(/\b(start(ing)?|working|room|section|moving|over|go|goe?s|doing|first|remodel(ing)?)\b/g, " "));
  if (left.length) return null;
  const job = piece.match(JOB)?.[1];
  return title(m[0]) + (job && !["remodel", "gut"].includes(job) ? `, ${job}` : job === "gut" ? ", full gut" : "");
}

/** Which line is being talked about: by name, or the last one for "that" and "it". */
function findLine(s: VState, said: string, items: PriceItem[]): VLine | undefined {
  const w = new Set(words(said));
  const byId = new Map(items.map((i) => [i.id, i]));
  let best: VLine | undefined;
  let top = 0;
  for (const l of s.lines) {
    const own = new Set([...words(l.name), ...words(l.itemId ? (byId.get(l.itemId)?.trade ?? "") : "")]);
    const n = [...w].filter((x) => own.has(x)).length;
    if (n && n >= top) {
      top = n;
      best = l;
    }
  }
  return best ?? (w.size ? undefined : s.lines.find((l) => l.id === s.lastId));
}

/** Says tile sizes and "tile the floor" the way the price list does, so they can't be mistaken for other items or sizes. */
function tileTalk(text: string, tileOpen: boolean): string {
  if (!tileOpen && !/\btil(e|es|ing)\b/.test(text)) return text;
  let t = text.replace(/\btil(?:e|ing) (?:the |a |her |his |their )?(?:shower |bath |bathroom )?(?:floors?|walls?|ceiling)\b/g, "tile");
  if (/\b(larger than|or smaller)\b/.test(t)) return t;
  t = t
    .replace(/\b(?:large|larger|big|bigger|oversized?)(?: format)? (tiles?|ones?)\b/g, "tile larger 12x24")
    .replace(/\b(?:small|smaller)(?: format)? (tiles?|ones?)\b/g, "tile smaller 12x24");
  return t.replace(/\b(6|8|12|16|18|24|32|36|48)\s*(?:x|by|\u00d7)\s*(6|8|12|16|18|24|32|36|48)\b(?! ?(?:sq|f(?:ee|oo)?t))/g, (m, a, b, at: number) =>
    /(larger|smaller) $/.test(t.slice(0, at)) ? m : Math.max(+a, +b) <= 24 && Math.min(+a, +b) <= 12 ? "smaller 12x24" : "larger 12x24",
  );
}

export function understand(raw: string, s: VState, items: PriceItem[]): Command[] {
  const ix = index(items.filter((i) => i.active));
  const asked = nextQuestion(s);
  const tileOpen = !!asked && s.lines.some((l) => l.id === asked.lineId && l.options?.some((id) => id.startsWith("tile-install")));
  const text = tileTalk(normal(digits(raw).replace(/\b(um+|uh+|er)\b,?/g, " ").replace(/\s+/g, " ").trim()), tileOpen);
  if (!text) return [];

  const removing = text.match(/^(?:okay |ok |no |actually |,)*(?:take|demo|delete|scratch|drop|cancel|forget)\b(.*)$/);
  // "Take that off", "remove the countertops": only when that's already on the list (otherwise it's tear-out work).
  if (removing && (/\b(that|it|this|last)\b/.test(removing[1]) || /\boff\b/.test(removing[1]) || /^(delete|scratch|drop|cancel|forget)/.test(text))) {
    const named = removing[1].replace(/\b(that|it|this|last|one|off|item)\b/g, " ");
    return [{ action: "remove", lineId: findLine(s, named, items)?.id ?? (words(named).length ? "none" : null) }];
  }

  const changing = text.match(/^(?:okay |ok |no |actually |wait |,)*(?:change|make|set|switch|correct)\b(.*)$/);
  if (changing && s.lines.length) {
    const f = facts(changing[1]);
    const line = findLine(s, f.rest.replace(/\b(that|it|this|last|one|should|from)\b/g, " "), items);
    const swap = changing[1].match(/\bto (.*)$/);
    const to = swap && f.qty === null && f.price === null ? rank(ix, swap[1], facts(swap[1]), line?.trade ?? null)[0]?.e.item.id : null;
    const target = to ? findLine(s, changing[1].split(" to ")[0].replace(/\b(that|it|this)\b/g, " "), items) ?? line : line;
    return [{ action: "change", lineId: target?.id ?? "none", itemId: to, qty: f.qty, unit: f.unit, price: f.price, priceIsTotal: f.priceIsTotal, coats: f.coats }];
  }

  const out: Command[] = [];
  const open = nextQuestion(s);
  const chunks = text.split(/\b(?:and |then |now |okay |ok )*(?:let's |lets )?(?:add|next)(?: on)?(?: another| an| a| one more)?(?: new)?(?: item| thing| line)?\b[,.:]?/).filter((c) => /[a-z\d]/.test(c));

  chunks.forEach((chunk, n) => {
    // An answer to the question on screen ("45 square feet", "LVP", "3 dollars").
    const line = n === 0 && open && !/\b(add|next)\b/.test(text.slice(0, 12)) ? s.lines.find((l) => l.id === open.lineId) : undefined;
    if (line && open) {
      const f = facts(chunk, open.need === "price" ? (MEASURED.includes(line.unit) ? "cents" : "hundreds") : undefined);
      if (line.options) {
        const said = chunk;
        const fit = rank(ix, said, f, line.trade, new Set(line.options))[0] ?? rank(ix, said, f, line.trade)[0];
        if (fit && fit.score >= 0.42) {
          out.push({ action: "change", lineId: line.id, itemId: fit.e.item.id, qty: f.qty, unit: f.unit, price: f.price, priceIsTotal: f.priceIsTotal, coats: f.coats });
          return;
        }
      } else if (!words(f.rest).length && (f.qty !== null || f.price !== null || f.coats !== null)) {
        const bare = open.need === "price" && f.price === null && !f.unit; // "150" answers "what's your price?"
        out.push({ action: "change", lineId: line.id, qty: bare ? null : f.qty, unit: f.unit, price: bare ? f.qty : f.price, priceIsTotal: f.priceIsTotal, coats: f.coats });
        return;
      }
    }

    const pieces = chunk
      .split(/[,;:]\s|[.?!](?:\s|$)|\band (?=\d|a |an |the |also |then |i |we )|\b(?:also|plus|then)\b/)
      // "insulation 300 feet and hang drywall 300 feet" is two items
      .flatMap((p) => (p.split(" and ").length > 1 && p.split(" and ").every((x) => /\d/.test(x)) ? p.split(" and ") : [p]))
      .map((p) => p.trim())
      .filter((p) => /[a-z\d]/.test(p));

    // First gather what was said about each item, then look each one up with everything known about it.
    type Talk = Facts & { said: string };
    const talks: Talk[] = [];
    let hint: Trade | null = null;
    let early: Facts | null = null; // a size said before its item
    const numbers = (t: Facts, f: Facts) => {
      t.qty ??= f.qty;
      t.unit ??= f.unit;
      t.price ??= f.price;
      t.coats ??= f.coats;
      t.priceIsTotal ||= f.priceIsTotal;
    };

    for (const piece of pieces) {
      const here = [...out].reverse().find((c) => c.action === "room")?.name ?? s.room;
      const job = piece.match(JOB)?.[1];
      if (job && !talks.length && !words(piece.replace(JOB, " ").replace(/\bjob\b/g, " ")).length) {
        out.push({ action: "room", name: [here.split(",")[0].replace(/^full gut$/i, ""), job === "gut" ? "full gut" : job].filter(Boolean).join(", ") });
        continue;
      }
      const room = roomCommand(piece);
      if (room) {
        out.push({ action: "room", name: room });
        continue;
      }
      const f = facts(piece, undefined, /\d/.test(chunk.replace(piece, "")));
      const w = words(f.rest);
      const cur = talks.at(-1);
      const dimWord = w.length === 1 && /^\d+x\d+$/.test(w[0]) ? w[0] : f.rest.match(/\b(\d+x\d+)\b/)?.[1] ?? null;
      if (!w.length || (w.length === 1 && dimWord)) {
        if (cur && dimWord) {
          cur.said += ` ${dimWord}`;
          continue;
        }
        if (!w.length) {
          if (cur) numbers(cur, f);
          else if (f.qty !== null || f.price !== null || f.coats !== null) early = f;
          else if (dimWord) early = { qty: null, unit: null, price: null, priceIsTotal: false, coats: null, rest: dimWord };
          continue;
        }
      }
      const trade = TRADE_WORDS.find(([re]) => re.test(f.rest));
      if (!talks.length && !hint && trade && w.every((x) => words(trade[0].exec(f.rest)![0]).includes(x)) && f.qty === null && pieces.length > 1) {
        hint = trade[1];
        continue;
      }
      if (cur && !(cur.qty !== null && f.qty !== null)) {
        // "Cabinet install, labor only" is one item; "base cabinets, quartz tops" is two.
        const before = rank(ix, cur.said, cur, hint)[0];
        const both = rank(ix, `${cur.said} ${f.rest}`, { unit: cur.unit ?? f.unit }, hint)[0];
        const alone = rank(ix, f.rest, f, hint)[0];
        if (!alone || (both && both.score >= (before?.score ?? 0) && both.score >= alone.score - 0.02)) {
          if (alone) cur.said += ` ${f.rest}`;
          numbers(cur, f);
          continue;
        }
      }
      const t: Talk = { ...f, said: f.rest };
      if (early) {
        numbers(t, early);
        if (early.rest && /\d+x\d+/.test(early.rest)) t.said += ` ${early.rest}`;
      }
      early = null;
      talks.push(t);
    }

    const ofTrade = (t: Trade) => ix.list.filter((e) => e.item.trade === t).map((e) => e.item.id);
    // "Add another item, painting." and nothing else yet: ask which.
    if (!talks.length && hint) out.push({ action: "add", name: hint, options: ofTrade(hint) });

    for (const t of talks) {
      const trade = TRADE_WORDS.find(([re]) => re.test(t.said));
      const w = words(t.said);
      const c: Command = { action: "add", qty: t.qty, unit: t.unit, price: t.price, priceIsTotal: t.priceIsTotal, coats: t.coats };
      out.push(c);
      const label = t.said.replace(/\b(i'm|we're|i|we|going to|gonna|need|want)\b/g, " ").replace(/[^a-z0-9' -]/g, " ").replace(/\s+/g, " ").trim().replace(/^(to|the|a|an|some|of) /, "").replace(/^[a-z]/, (x) => x.toUpperCase());
      if (trade && w.every((x) => words(trade[0].exec(t.said)![0]).includes(x)) && !ix.list.some((e) => e.main.size === w.length && w.every((x) => e.main.has(x)))) {
        const list = rank(ix, t.said, t, trade[1]);
        const sized = /\b\d+x\d+\b/.test(t.said);
        if (sized && list[0] && list[0].score >= 0.68 && close(list).length === 1) {
          c.itemId = list[0].e.item.id;
          if (c.qty === null && list[0].e.item.unit === "each") c.qty = 1;
          continue;
        }
        c.name = trade[1];
        // "tile" should offer every tile choice, including natural stone.
        c.options = trade[1] === "Tile" ? ofTrade("Tile") : list.length > 1 && list.length < 9 ? list.map((x) => x.e.item.id) : ofTrade(trade[1]);
        continue;
      }
      const list = rank(ix, t.said, t, hint ?? null);
      const top = list[0];
      if (!top || top.score < 0.42) {
        c.name = label;
        c.trade = hint ?? trade?.[1] ?? null;
        continue;
      }
      const near = close(list);
      if (near.length > 1 || (top.score < 0.68 && w.some((x) => !ix.knows(x) && !WEAK.has(x)))) {
        // Not sure what it is: offer everything that's fairly close.
        c.options = (near.length > 1 ? near : list.filter((x) => top.score - x.score < 0.25)).slice(0, 8).map((x) => x.e.item.id);
        c.name = label;
        continue;
      }
      c.itemId = top.e.item.id;
      if (c.qty === null && top.e.item.unit === "each" && !/[a-z]{2}[^s\W]s\b/.test(t.said)) c.qty = 1;
    }
  });
  return out;
}
