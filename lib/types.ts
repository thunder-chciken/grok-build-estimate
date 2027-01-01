export type Unit = "each" | "sq ft" | "sq yd" | "lin ft" | "hour" | "day" | "room" | "job" | "allowance";

export const UNITS: Unit[] = ["each", "sq ft", "sq yd", "lin ft", "hour", "day", "room", "job", "allowance"];

export const TRADES = [
  "Demolition",
  "Framing & Carpentry",
  "Plumbing",
  "Electrical",
  "HVAC",
  "Insulation & Drywall",
  "Tile",
  "Flooring",
  "Cabinets & Countertops",
  "Fixtures & Hardware",
  "Doors, Trim & Windows",
  "Painting",
  "Exterior",
  "Cleanup & Disposal",
  "Permits & Fees",
  "Other",
] as const;

export type Trade = (typeof TRADES)[number];

/** One priced item in the master price book. unitPrice is our price per unit, before the contractor fee. */
export interface PriceItem {
  id: string;
  trade: Trade;
  name: string;
  unit: Unit;
  unitPrice: number;
  taxable: boolean;
  active: boolean;
  /** The owner saved or confirmed this price, so it is no longer a sample. */
  confirmed?: boolean;
}
