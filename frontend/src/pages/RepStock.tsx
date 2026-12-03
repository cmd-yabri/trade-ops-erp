import { useState } from "react";
import { Package, RefreshCw, Search, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMySummary } from "@/hooks/useReps";
import { formatMoney } from "@/lib/utils";

const num = (v: number | string | null | undefined) => Number(v ?? 0);

/** A sales rep's inventory: what is loaded on his car right now (the only stock he can sell from). */
export default function RepStock() {
  const { data, isLoading, refetch, isFetching } = useMySummary();
  const [q, setQ] = useState("");

  if (isLoading || !data) return <p className="py-16 text-center text-muted-foreground">جاري التحميل…</p>;
  const rows = data.car_stock.filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const value = data.car_stock.reduce((sum, s) => sum + num(s.quantity) * num(s.price), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground">مخزون سيارتي</h1>
          <p className="text-muted-foreground mt-1 flex items-center gap-1">
            <Truck className="w-4 h-4" />
            {data.profile.car ? `${data.profile.car_name}: البضاعة التي تبيع منها. يحمّلها المدير من «السيارات».` : "لم تُخصَّص لك سيارة بعد، اطلب من المدير."}
          </p>
        </div>
        <Button variant="outline" className="gap-2" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} /> تحديث
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 max-w-xl">
        <div className="rounded-xl border bg-card p-4">
          <div className="text-sm text-muted-foreground">عدد الأصناف</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{data.car_stock.length}</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className="text-sm text-muted-foreground">قيمتها بسعر البيع</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{formatMoney(value)}</div>
        </div>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        <div className="p-3 bg-muted/40 flex items-center gap-2">
          <Search className="w-4 h-4 text-muted-foreground" />
          <Input className="h-9 max-w-xs" placeholder="ابحث عن منتج..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <table className="w-full text-sm">
          <thead className="text-muted-foreground">
            <tr><th className="text-right p-3">المنتج</th><th className="text-left p-3">الكمية</th><th className="text-left p-3">سعر البيع</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={3} className="p-10 text-center text-muted-foreground">
                <Package className="w-8 h-8 mx-auto mb-2 opacity-50" />
                {data.car_stock.length === 0 ? "سيارتك فارغة." : "لا يوجد منتج بهذا الاسم على سيارتك."}
              </td></tr>
            )}
            {rows.map((s) => (
              <tr key={s.product} className="border-t">
                <td className="p-3">{s.name}</td>
                <td className="p-3 text-left tabular-nums" dir="ltr">{num(s.quantity)} {s.unit}</td>
                <td className="p-3 text-left tabular-nums text-muted-foreground" dir="ltr">{formatMoney(num(s.price))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
