"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GROUPS, ITEMS, groupFor, itemById } from "@/lib/book";
import { EMPTY, nextQuestion, pickCustom, pickItem, warnShowerTile, type VLine, type VState } from "@/lib/engine";
import { canDictate, dictate, record, type Listener } from "@/lib/listen";
import { applySaid, hearTyped } from "@/lib/talk";
import type { Command } from "@/lib/engine";

type Source = "built-in" | "grok";

const money = (n: number | null) => (n === null ? "—" : `$${n.toFixed(n % 1 ? 2 : 0)}`);
const lineTotal = (l: VLine) => (l.qty !== null && l.price !== null ? l.qty * l.price : null);

function clone(s: VState): VState {
  return { ...s, lines: s.lines.map((l) => ({ ...l, options: l.options ? [...l.options] : undefined, held: l.held ? { ...l.held } : undefined })) };
}

export function EstimateApp() {
  const [state, setState] = useState<VState>(EMPTY);
  const [past, setPast] = useState<VState[]>([]);
  const [heard, setHeard] = useState("");
  const [partial, setPartial] = useState("");
  const [typed, setTyped] = useState("");
  const [answer, setAnswer] = useState("");
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [grokReady, setGrokReady] = useState(false);
  const [source, setSource] = useState<Source>("built-in");
  const [addId, setAddId] = useState(ITEMS[0]?.id ?? "");
  const listener = useRef<Listener | null>(null);
  const stateRef = useRef(state);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const grokRef = useRef(false);
  stateRef.current = state;
  grokRef.current = grokReady;

  const question = nextQuestion(state);
  const total = state.lines.reduce((n, l) => n + (lineTotal(l) ?? 0), 0);

  useEffect(() => {
    fetch("/api/grok")
      .then((r) => r.json())
      .then((d: { grok?: boolean }) => setGrokReady(!!d.grok))
      .catch(() => setGrokReady(false));
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, VLine[]>();
    for (const g of GROUPS) map.set(g.name, []);
    map.set("Other", []);
    for (const l of state.lines) {
      const name = groupFor(l.itemId, l.trade);
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(l);
    }
    return [...map.entries()].filter(([, lines]) => lines.length);
  }, [state.lines]);

  function remember(next: VState) {
    const before = clone(stateRef.current);
    setPast((p) => [...p, before]);
    warnShowerTile(next);
    stateRef.current = next; // the next sentence can land before the screen redraws
    setState(next);
  }

  /** One sentence at a time, so fast talking can't drop an item. */
  function say(text: string): Promise<void> {
    queue.current = queue.current.then(() => handle(text)).catch(() => setError("That one didn't work. Say it again."));
    return queue.current;
  }

  async function handle(text: string) {
    const said = text.trim();
    if (!said) return;
    setHeard(said);
    setPartial("");
    setError("");
    let next = stateRef.current;
    let notes: string[] = [];
    let used: Source = "built-in";

    if (grokRef.current) {
      try {
        const q = nextQuestion(next);
        const res = await fetch("/api/grok", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: said,
            room: next.room,
            question: q,
            lastLine: next.lastId ?? null,
            lines: next.lines.map((l) => ({ id: l.id, name: l.name, qty: l.qty, unit: l.unit })),
            items: ITEMS.map((i) => `${i.id} | ${i.trade} | ${i.name} | ${i.unit}`),
          }),
        });
        const data = (await res.json()) as { commands?: Command[]; error?: string };
        if (res.ok && Array.isArray(data.commands)) {
          const r = applySaid(said, data.commands, next, ITEMS);
          next = r.state;
          notes = r.notes;
          used = "grok";
        }
      } catch {
        used = "built-in";
      }
    }

    if (used === "built-in") {
      const r = hearTyped(said, next, ITEMS);
      next = r.state;
      notes = r.notes;
    }

    setSource(used);
    remember(next);
    setNote(notes.join(" "));
  }

  function stopMic() {
    listener.current?.stop();
    listener.current = null;
    setListening(false);
    setPartial("");
  }

  async function toggleMic() {
    setError("");
    if (listening) {
      stopMic();
      return;
    }
    try {
      if (grokRef.current) {
        listener.current = await record({
          error: (m) => {
            setError(m);
            stopMic();
          },
          phrase: async (audio) => {
            try {
              const body = new FormData();
              body.append("file", audio);
              const res = await fetch("/api/grok", { method: "POST", body });
              const data = (await res.json()) as { text?: string };
              if (res.ok && data.text) await say(data.text);
              else throw new Error("fallback");
            } catch {
              setError("Grok could not hear that. Type it, or use the built-in listener.");
            }
          },
        });
      } else {
        if (!canDictate()) throw new Error("This browser can't turn speech into text. Type it instead, or use Chrome.");
        listener.current = dictate({
          error: (m) => {
            setError(m);
            stopMic();
          },
          text: (t) => {
            void say(t);
          },
          partial: setPartial,
        });
      }
      setListening(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The microphone stopped working.");
    }
  }

  function undo() {
    const prev = past.at(-1);
    if (!prev) return;
    setPast((p) => p.slice(0, -1));
    stateRef.current = prev;
    setState(prev);
    setNote("Undid the last change.");
  }

  function startOver() {
    const before = clone(stateRef.current);
    setPast((p) => [...p, before]);
    stateRef.current = EMPTY;
    setState(EMPTY);
    setHeard("");
    setPartial("");
    setNote("Started over.");
  }

  function editLine(id: string, patch: Partial<VLine>) {
    const next = clone(state);
    const line = next.lines.find((l) => l.id === id);
    if (!line) return;
    Object.assign(line, patch);
    remember(next);
  }

  function removeLine(id: string) {
    const next = clone(state);
    next.lines = next.lines.filter((l) => l.id !== id);
    next.lastId = next.lines.at(-1)?.id;
    remember(next);
  }

  function addManual() {
    const item = itemById(addId);
    if (!item) return;
    const r = hearTyped(`Add another item, ${item.name}`, state, ITEMS);
    remember(r.state);
    setNote(r.notes.join(" "));
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-5 px-4 py-5">
      <p className="border-4 border-black bg-[var(--gold)] px-4 py-3 text-center text-2xl font-bold tracking-wide">
        TEST. Prices are made up.
      </p>

      <header className="flex flex-col gap-2">
        <h1 className="text-4xl font-bold leading-tight">Bathroom estimate</h1>
        <p className="text-xl">
          Using: {source === "grok" ? "Grok" : "built-in matcher"}
          {grokReady ? "" : " · Grok is off (no key). That path is untested."}
        </p>
        {state.room ? <p className="text-2xl font-bold">Room: {state.room}</p> : null}
      </header>

      <section className="flex flex-col items-center gap-3 border-4 border-black bg-white p-4">
        <button
          type="button"
          onClick={() => void toggleMic()}
          className={`h-36 w-36 rounded-full border-4 border-black text-4xl font-bold ${listening ? "bg-[#c41212] text-white" : "bg-[var(--gold)]"}`}
        >
          {listening ? "Stop" : "Talk"}
        </button>
        <p className="text-center text-xl">{listening ? "Listening. Tap Stop when you are done." : "Tap Talk, then speak. Tap again to stop."}</p>
        <p className="min-h-12 w-full border-2 border-black bg-[var(--paper)] px-3 py-2 text-2xl" aria-live="polite">
          {partial || heard || "Words you say will show here."}
        </p>
      </section>

      {question ? (
        <section className="flex flex-col gap-3 border-4 border-black bg-[var(--gold)] p-4">
          <h2 className="text-2xl font-bold">Question</h2>
          <p className="text-2xl">{question.text}</p>
          {question.need === "item"
            ? state.lines
                .find((l) => l.id === question.lineId)
                ?.options?.map((id) => {
                  const item = itemById(id);
                  if (!item) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      className="min-h-16 border-4 border-black bg-white px-4 text-left text-2xl font-bold"
                      onClick={() => remember(pickItem(state, question.lineId, item))}
                    >
                      {item.name}
                    </button>
                  );
                })
            : null}
          {question.need === "item" ? (
            <button
              type="button"
              className="min-h-16 border-4 border-black bg-white px-4 text-2xl font-bold"
              onClick={() => remember(pickCustom(state, question.lineId))}
            >
              None of these
            </button>
          ) : null}
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void say(answer);
              setAnswer("");
            }}
          >
            <label htmlFor="answer" className="text-xl font-bold">
              Answer by typing
            </label>
            <input
              id="answer"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              className="min-h-16 w-full border-4 border-black bg-white px-3 text-2xl"
            />
            <button type="submit" className="min-h-16 border-4 border-black bg-black px-4 text-2xl font-bold text-white">
              Send answer
            </button>
          </form>
        </section>
      ) : null}

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void say(typed);
          setTyped("");
        }}
      >
        <label htmlFor="typed" className="text-2xl font-bold">
          Or type it
        </label>
        <textarea
          id="typed"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          rows={3}
          className="w-full border-4 border-black bg-white px-3 py-3 text-2xl"
          placeholder="Add another item, traditional shower."
        />
        <button type="submit" className="min-h-16 border-4 border-black bg-black px-4 text-2xl font-bold text-white">
          Add what I typed
        </button>
      </form>

      {error ? <p className="border-4 border-black bg-[var(--warn-bg)] px-3 py-3 text-xl font-bold text-[var(--warn)]">{error}</p> : null}
      {note ? <p className="text-xl">{note}</p> : null}

      <section className="flex flex-col gap-4">
        <h2 className="text-3xl font-bold">The list</h2>
        {grouped.length === 0 ? <p className="text-xl">Nothing on the list yet.</p> : null}
        {grouped.map(([name, lines]) => (
          <div key={name} className="flex flex-col gap-3">
            <h3 className="border-b-4 border-black pb-1 text-2xl font-bold">{name}</h3>
            {lines.map((l) => (
              <article key={l.id} className="flex flex-col gap-3 border-4 border-black bg-white p-3">
                <p className="text-2xl font-bold">{l.name}</p>
                {l.check ? <p className="bg-[var(--warn-bg)] px-2 py-1 text-xl font-bold text-[var(--warn)]">{l.check}</p> : null}
                <label className="flex flex-col gap-1 text-xl">
                  Size ({l.unit})
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={l.qty ?? ""}
                    onChange={(e) => editLine(l.id, { qty: e.target.value === "" ? null : Number(e.target.value) })}
                    className="min-h-14 border-4 border-black px-3 text-2xl"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xl">
                  Price
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={l.price ?? ""}
                    onChange={(e) => editLine(l.id, { price: e.target.value === "" ? null : Number(e.target.value) })}
                    className="min-h-14 border-4 border-black px-3 text-2xl"
                  />
                </label>
                <p className="text-2xl font-bold">Line total: {money(lineTotal(l))}</p>
                <button type="button" className="min-h-14 border-4 border-black bg-white text-xl font-bold" onClick={() => removeLine(l.id)}>
                  Remove
                </button>
              </article>
            ))}
          </div>
        ))}
        <p className="border-4 border-black bg-black px-4 py-4 text-3xl font-bold text-white">Total: {money(total)}</p>
      </section>

      <section className="flex flex-col gap-3 border-4 border-black bg-white p-4">
        <h2 className="text-2xl font-bold">Add item by hand</h2>
        <label htmlFor="manual" className="text-xl">
          Pick from the list
        </label>
        <select id="manual" value={addId} onChange={(e) => setAddId(e.target.value)} className="min-h-16 border-4 border-black bg-white px-3 text-xl">
          {GROUPS.map((g) => (
            <optgroup key={g.name} label={g.name}>
              {g.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button type="button" onClick={addManual} className="min-h-16 border-4 border-black bg-[var(--gold)] text-2xl font-bold">
          Add item
        </button>
      </section>

      <div className="mb-8 flex flex-col gap-3 sm:flex-row">
        <button type="button" onClick={undo} className="min-h-16 flex-1 border-4 border-black bg-white text-2xl font-bold">
          Undo
        </button>
        <button type="button" onClick={startOver} className="min-h-16 flex-1 border-4 border-black bg-white text-2xl font-bold">
          Start over
        </button>
      </div>
    </main>
  );
}
