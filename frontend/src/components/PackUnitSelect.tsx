import { SimpleSelect } from "@/components/SimpleSelect";
import { switchPack, unitOptions, type PackedLine, type ProductPack } from "@/lib/packs";

interface Props<T extends PackedLine> {
  product?: { unit?: string; packs?: ProductPack[]; selling_price?: string; unit_cost?: string } | null;
  item: T;
  /** "unit_price" for sales and offers, "unit_cost" for purchases */
  priceKey: "unit_price" | "unit_cost";
  onItem: (next: T) => void;
  disabled?: boolean;
}

/** Unit chooser of an item row (piece / small box / box / carton). Renders nothing for products without packs. */
export function PackUnitSelect<T extends PackedLine>({ product, item, priceKey, onItem, disabled }: Props<T>) {
  if (!product?.packs?.length) return null;
  const base = Number(priceKey === "unit_cost" ? product.unit_cost : product.selling_price || product.unit_cost) || 0;
  return (
    <div className="w-36 space-y-1">
      <label className="text-xs font-medium leading-none">الوحدة</label>
      <SimpleSelect
        value={item.pack_name || "__base"}
        disabled={disabled}
        onChange={(v) => {
          const pack = v === "__base" ? null : product.packs!.find((p) => p.name === v) ?? null;
          onItem(switchPack(item, pack, priceKey, base));
        }}
        options={unitOptions(product.unit, product.packs).map((o) => ({ ...o, value: o.value || "__base" }))}
      />
    </div>
  );
}
