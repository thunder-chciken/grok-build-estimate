import type { PriceItem } from "./types.ts";
import { applyCommands, nextQuestion, type Command, type Question, type VState } from "./engine.ts";
import { understand } from "./match.ts";

export type TalkResult = {
  state: VState;
  notes: string[];
  question: Question | null;
  source: "built-in" | "grok";
};

let seq = 0;
export const newLineId = () => `L${++seq}`;
export function resetLineIds() {
  seq = 0;
}

/** The path the typing box uses when Grok is off, and the backup when Grok fails. */
export function hearTyped(text: string, state: VState, items: PriceItem[], id: () => string = newLineId): TalkResult {
  const said = text.trim();
  if (!said) return { state, notes: [], question: nextQuestion(state), source: "built-in" };
  const commands = understand(said, state, items);
  const result = applyCommands(state, commands, items, said, id);
  return { ...result, question: nextQuestion(result.state), source: "built-in" };
}

/** Apply commands from Grok (or any suggester). The engine still decides. */
export function applySaid(text: string, commands: Command[], state: VState, items: PriceItem[], id: () => string = newLineId): TalkResult {
  const result = applyCommands(state, commands, items, text, id);
  return { ...result, question: nextQuestion(result.state), source: "grok" };
}
