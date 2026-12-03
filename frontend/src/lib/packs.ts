/**
 * Packs: a product is stocked in its own unit (piece) and may have bigger packings (small box, box, carton).
 * Lines of orders keep quantity and price per BASE unit; `pack_name`/`pack_factor`/`pack_price` only remember
 * how the user typed them, so a line can read "2 cartons at $55".
 */
export interface ProductPack {
  id?: number;
  name: string;
  /** base units in one pack */
  factor: string | number;
  /** selling price of one pack (optional) */
  price?: string | number | null;
}

/** One row of the chain editor: "a <name> holds <per> of the previous unit". */
export interface PackRow {
  name: string;
  per: string;
  price: string;
}

export interface PackedLine {
  quantity: number;
  pack_name?: string;
  pack_factor?: number | string;
  /** what the user typed as the price of ONE pack */
  pack_price?: string;
}

export const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round((n + Number.EPSILON) * f) / f;
};

export const factorOf = (line: Pick<PackedLine, "pack_factor">) => Number(line.pack_factor) || 1;

/**
 * Money of a line, same rule as the server (backend/inventory/amounts.py): a line typed in packs is priced per
 * pack at whole cents, so 50 cartons at 8.00 make 400.00 although the stored piece price is 0.3333.
 */
export const lineAmount = (quantity: number, price: number | string, packFactor?: number | string | null) => {
  const factor = Number(packFactor) || 1;
  const unit = Number(price) || 0;
  if (factor > 1) return round((quantity / factor) * round(unit * factor, 2), 2);
  return round(quantity * unit, 2);
};

/** Quantity as typed (in packs). */
export const packQty = (line: PackedLine) => round(line.quantity / factorOf(line), 3);

/** Chain rows (small box = 5 pieces, box = 10 small boxes ...) -> absolute packs. */
export function rowsToPacks(rows: PackRow[]): ProductPack[] {
  let factor = 1;
  const out: ProductPack[] = [];
  for (const row of rows) {
    const per = parseFloat(row.per);
    if (!row.name.trim() || !(per > 0)) continue;
    factor = round(factor * per, 3);
    out.push({ name: row.name.trim(), factor, price: row.price === "" ? null : row.price });
  }
  return out;
}

/** Absolute packs -> chain rows, smallest first. */
export function packsToRows(packs: ProductPack[] | undefined): PackRow[] {
  const sorted = [...(packs ?? [])].sort((a, b) => Number(a.factor) - Number(b.factor));
  let prev = 1;
  return sorted.map((p) => {
    const f = Number(p.factor);
    const row = { name: p.name, per: String(round(f / prev, 3)), price: p.price == null ? "" : String(Number(p.price)) };
    prev = f;
    return row;
  });
}

/** 570 pieces -> "2 كرتونة + 1 علبة + 4 قطعة". Falls back to the plain number when the product has no packs. */
export function formatPacks(quantity: number, packs: ProductPack[] | undefined, baseUnit = ""): string {
  const base = `${round(quantity, 3)}${baseUnit ? " " + baseUnit : ""}`;
  if (!packs?.length || !(quantity > 0)) return base;
  let left = round(quantity, 3);
  const parts: string[] = [];
  for (const p of [...packs].sort((a, b) => Number(b.factor) - Number(a.factor))) {
    const f = Number(p.factor);
    const count = Math.floor(left / f + 1e-9);
    if (count > 0) {
      parts.push(`${count} ${p.name}`);
      left = round(left - count * f, 3);
    }
  }
  if (left > 0) parts.push(`${left}${baseUnit ? " " + baseUnit : ""}`);
  return parts.join(" + ");
}

/** The unit chooser for a row: the base unit first, then the packs. */
export const unitOptions = (baseUnit: string | undefined, packs: ProductPack[] | undefined) => [
  { value: "", label: baseUnit || "الوحدة" },
  ...[...(packs ?? [])]
    .sort((a, b) => Number(a.factor) - Number(b.factor))
    .map((p) => ({ value: p.name, label: `${p.name} (${round(Number(p.factor), 3)})` })),
];

/**
 * Switches a line to another unit. Keeps the number the user sees (2 -> still 2, now cartons) and re-prices
 * the line from the pack's own price, or from the base price x factor.
 */
export function switchPack<T extends PackedLine>(
  line: T,
  pack: ProductPack | null,
  priceKey: "unit_price" | "unit_cost",
  basePrice: number,
): T {
  const shown = packQty(line);
  const factor = pack ? Number(pack.factor) : 1;
  const packPrice = pack?.price != null && pack.price !== "" ? Number(pack.price) : round(basePrice * factor, 2);
  return {
    ...line,
    pack_name: pack?.name ?? "",
    pack_factor: factor,
    pack_price: pack ? String(packPrice) : undefined,
    quantity: round(shown * factor, 3),
    [priceKey]: pack ? String(round(packPrice / factor, 4)) : String(basePrice),
  };
}

/** The price box shows the pack price while a pack is chosen, the base price otherwise. */
export const shownPrice = (line: PackedLine & Record<string, unknown>, priceKey: "unit_price" | "unit_cost") => {
  if (!line.pack_name) return String(line[priceKey] ?? "");
  if (line.pack_price != null) return line.pack_price;
  return String(round(Number(line[priceKey]) * factorOf(line), 4));
};

/** The user typed a new pack price: keep it as typed and derive the per-base-unit price from it. */
export function typePackPrice<T extends PackedLine>(line: T, text: string, priceKey: "unit_price" | "unit_cost"): T {
  if (!line.pack_name) return { ...line, [priceKey]: text };
  if (text === "") return { ...line, pack_price: "", [priceKey]: "" };
  const n = parseFloat(text);
  return { ...line, pack_price: text, [priceKey]: Number.isFinite(n) ? String(round(n / factorOf(line), 4)) : "0" };
}

/** Load a saved line back into the editor state. */
export function loadPack(item: { pack_name?: string; pack_factor?: number | string; unit_price?: string; unit_cost?: string }) {
  const factor = Number(item.pack_factor) || 1;
  const price = Number(item.unit_price ?? item.unit_cost ?? 0);
  return item.pack_name
    ? { pack_name: item.pack_name, pack_factor: factor, pack_price: String(round(price * factor, 4)) }
    : { pack_name: "", pack_factor: 1 };
}

/** Quantity of a saved line for printouts and lists: "2 كرتونة" or the plain number. */
export const lineQty = (item: { quantity: number | string; pack_name?: string; pack_factor?: number | string }): string => {
  const q = Number(item.quantity);
  return item.pack_name ? `${round(q / (Number(item.pack_factor) || 1), 3)} ${item.pack_name}` : String(round(q, 3));
};

/** Price of one shown unit (per pack when the line was typed in packs). */
export const linePrice = (
  item: { pack_name?: string; pack_factor?: number | string },
  perBase: number | string,
): number => round(Number(perBase) * (item.pack_name ? Number(item.pack_factor) || 1 : 1), 4);
