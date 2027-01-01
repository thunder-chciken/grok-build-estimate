import type { PriceItem } from "./types.ts";
import book from "../data/bathroom-items.json";

export type BookGroup = { name: string; items: PriceItem[] };

export const GROUPS = (book as { groups: BookGroup[] }).groups;
export const ITEMS: PriceItem[] = GROUPS.flatMap((g) => g.items);

export function itemById(id: string): PriceItem | undefined {
  return ITEMS.find((i) => i.id === id);
}

export function groupFor(itemId: string | undefined, trade: string): string {
  if (itemId) {
    const g = GROUPS.find((x) => x.items.some((i) => i.id === itemId));
    if (g) return g.name;
  }
  const byTrade = GROUPS.find((x) => x.items.some((i) => i.trade === trade));
  return byTrade?.name ?? "Other";
}
