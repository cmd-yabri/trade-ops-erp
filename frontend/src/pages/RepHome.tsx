import { Link } from "react-router-dom";
import { BookUser, FileText, ShoppingBasket, Target, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFeatures } from "@/contexts/FeaturesContext";
import { useAuth } from "@/contexts/AuthContext";
import { ThermalPrinterDialog } from "@/components/ThermalPrinter";
import { useMySummary } from "@/hooks/useReps";
import { ProgressBar } from "@/pages/Reps";
import { cn, formatMoney } from "@/lib/utils";

const num = (v: number | string | null | undefined) => Number(v ?? 0);

function Card({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={cn("text-2xl font-bold mt-1 tabular-nums", tone)}>{value}</div>
    </div>
  );
}

/** A sales rep's home: only his own figures and the stock of his car. */
export default function RepHome() {
  const { user } = useAuth();
  const { features } = useFeatures();
  const { data, isLoading } = useMySummary();

  if (isLoading || !data) return <p className="py-16 text-center text-muted-foreground">جاري التحميل…</p>;
  const noCar = !data.profile.car;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground">أهلاً {user?.first_name}</h1>
          <p className="text-muted-foreground mt-1 flex items-center gap-1">
            <Truck className="w-4 h-4" /> {noCar ? "لم تُخصَّص لك سيارة بعد، اطلب من المدير." : `سيارتك: ${data.profile.car_name}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThermalPrinterDialog />
          <Button asChild variant="brand" className="gap-2" disabled={noCar}>
            <Link to="/pos"><ShoppingBasket className="w-4 h-4" /> بيع جديد</Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="مبيعات اليوم" value={formatMoney(num(data.today.sales))} />
        <Card label="تحصيل اليوم" value={formatMoney(num(data.today.collected))} tone="text-emerald-600" />
        <Card label="مبيعات هذا الشهر" value={formatMoney(num(data.month.sales))} />
        <Card label="ديون عملائي" value={formatMoney(num(data.month.debt))} tone={num(data.month.debt) > 0 ? "text-amber-600" : ""} />
      </div>

      <div className="rounded-xl border bg-card p-4 space-y-2">
        <div className="font-semibold flex items-center gap-2"><Target className="w-5 h-5 text-primary" /> هدفي هذا الشهر</div>
        <div className="text-sm text-muted-foreground">
          {num(data.target) > 0 ? `${formatMoney(num(data.month.sales))} من ${formatMoney(num(data.target))}` : "لم يحدّد المدير هدفاً شهرياً بعد."}
        </div>
        <ProgressBar value={data.progress} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="p-3 font-semibold bg-muted/40 flex items-center gap-2"><Truck className="w-4 h-4" /> مخزون سيارتي</div>
          <table className="w-full text-sm">
            <thead className="text-muted-foreground">
              <tr><th className="text-right p-3">المنتج</th><th className="text-left p-3">الكمية</th><th className="text-left p-3">السعر</th></tr>
            </thead>
            <tbody>
              {data.car_stock.length === 0 && <tr><td colSpan={3} className="p-8 text-center text-muted-foreground">سيارتك فارغة.</td></tr>}
              {data.car_stock.map((s) => (
                <tr key={s.product} className="border-t">
                  <td className="p-3">{s.name}</td>
                  <td className="p-3 text-left tabular-nums" dir="ltr">{num(s.quantity)} {s.unit}</td>
                  <td className="p-3 text-left tabular-nums text-muted-foreground" dir="ltr">{formatMoney(num(s.price))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-3">
          <Button asChild variant="outline" className="w-full justify-start gap-2"><Link to="/sales-orders"><FileText className="w-4 h-4" /> مبيعاتي</Link></Button>
          {features.accounts && (
            <Button asChild variant="outline" className="w-full justify-start gap-2"><Link to="/accounts"><BookUser className="w-4 h-4" /> عملائي وديونهم</Link></Button>
          )}
        </div>
      </div>
    </div>
  );
}
