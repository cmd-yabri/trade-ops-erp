import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rowsToPacks, round, type PackRow } from "@/lib/packs";

interface Props {
  baseUnit: string;
  rows: PackRow[];
  onChange: (rows: PackRow[]) => void;
}

/**
 * Chain editor for bigger packings: "small box holds 5 pieces, box holds 10 small boxes, carton holds 5 boxes".
 * Each row only says how many of the PREVIOUS unit it holds; the totals in pieces are worked out below.
 */
export function PackEditor({ baseUnit, rows, onChange }: Props) {
  const base = baseUnit.trim() || "الوحدة";
  const packs = rowsToPacks(rows);
  const set = (i: number, patch: Partial<PackRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>وحدات أكبر لنفس المنتج (اختياري)</Label>
        {rows.length < 6 && (
          <Button type="button" variant="outline" size="sm" className="gap-1"
            onClick={() => onChange([...rows, { name: "", per: "", price: "" }])}>
            <Plus className="w-4 h-4" /> إضافة وحدة
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          مثال: علبة صغيرة = 5 {base}، علبة = 10 علب صغيرة، كرتونة = 5 علب. يبقى المخزون بوحدة «{base}» ويمكنك البيع والشراء بأي وحدة.
        </p>
      ) : (
        rows.map((row, i) => {
          const prev = i === 0 ? base : rows[i - 1].name.trim() || "الوحدة السابقة";
          const total = packs.find((p) => p.name === row.name.trim())?.factor;
          return (
            <div key={i} className="flex flex-wrap items-end gap-2 p-2 rounded-lg bg-muted/50">
              <div className="w-32 space-y-1">
                <Label className="text-xs">الاسم</Label>
                <Input value={row.name} placeholder={i === 0 ? "علبة صغيرة" : i === 1 ? "علبة" : "كرتونة"}
                  onChange={(e) => set(i, { name: e.target.value })} />
              </div>
              <div className="w-24 space-y-1">
                <Label className="text-xs">تحتوي على</Label>
                <Input type="number" min="0" step="any" value={row.per} onChange={(e) => set(i, { per: e.target.value })} />
              </div>
              <span className="pb-2 text-sm text-muted-foreground">{prev}</span>
              <div className="w-28 space-y-1">
                <Label className="text-xs">سعر بيعها (اختياري)</Label>
                <Input type="number" min="0" step="any" value={row.price} onChange={(e) => set(i, { price: e.target.value })} />
              </div>
              {total !== undefined && (
                <span className="pb-2 text-xs text-muted-foreground">= {round(Number(total), 3)} {base}</span>
              )}
              <Button type="button" variant="ghost" size="icon" className="text-destructive mr-auto"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          );
        })
      )}
    </div>
  );
}
