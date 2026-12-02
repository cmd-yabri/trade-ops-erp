import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Clock, Pencil, UserCheck, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/SimpleSelect";
import { useToast } from "@/hooks/use-toast";
import { useCars } from "@/hooks/useModules";
import { useFeatures } from "@/contexts/FeaturesContext";
import { useRepDetail, useReps, useSaveRepProfile, type RepProfile } from "@/hooks/useReps";
import { getErrorMessage } from "@/lib/errors";
import { cn, formatDate, formatMoney, todayLocal } from "@/lib/utils";

const num = (v: number | string | null | undefined) => Number(v ?? 0);
const addDays = (iso: string, days: number) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

type Range = "today" | "week" | "month" | "custom";

function rangeDates(range: Range, custom: { start: string; end: string }) {
  const today = todayLocal();
  if (range === "today") return { start: today, end: today };
  if (range === "week") return { start: addDays(today, -6), end: today };
  if (range === "month") return { start: today.slice(0, 8) + "01", end: today };
  return custom;
}

export function ProgressBar({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-muted-foreground">لم يُحدَّد هدف شهري</span>;
  const pct = Math.round(value * 100);
  return (
    <div className="space-y-1">
      <div className="h-2.5 rounded-full bg-muted overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", pct >= 100 ? "bg-emerald-500" : pct >= 50 ? "bg-primary" : "bg-amber-500")}
          style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      <div className="text-xs text-muted-foreground">{pct}% من الهدف الشهري</div>
    </div>
  );
}

function ago(iso: string | null) {
  if (!iso) return "لا نشاط بعد";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `قبل ${mins} دقيقة`;
  if (mins < 60 * 24) return `قبل ${Math.round(mins / 60)} ساعة`;
  return `قبل ${Math.round(mins / 1440)} يوم`;
}

export default function Reps() {
  const [range, setRange] = useState<Range>("month");
  const [custom, setCustom] = useState({ start: todayLocal().slice(0, 8) + "01", end: todayLocal() });
  const { start, end } = rangeDates(range, custom);
  const { data: reps = [], isLoading } = useReps(start, end);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground flex items-center gap-2">
            <UserCheck className="w-7 h-7 text-primary" /> المندوبون
          </h1>
          <p className="text-muted-foreground mt-1">متابعة مبيعات كل مندوب وتحصيله وديونه ومخزون سيارته وتقدمه نحو هدفه.</p>
        </div>
        <Button asChild variant="outline" className="gap-2">
          <Link to="/settings"><UserPlus className="w-4 h-4" /> إضافة مندوب (من الإعدادات ← المستخدمون)</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([["today", "اليوم"], ["week", "آخر 7 أيام"], ["month", "هذا الشهر"], ["custom", "مخصص"]] as const).map(([k, label]) => (
          <Button key={k} size="sm" variant={range === k ? "brand" : "outline"} onClick={() => setRange(k)}>{label}</Button>
        ))}
        {range === "custom" && (
          <>
            <Input type="date" className="w-40" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} />
            <span>إلى</span>
            <Input type="date" className="w-40" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
          </>
        )}
      </div>

      {isLoading ? (
        <p className="py-16 text-center text-muted-foreground">جاري التحميل…</p>
      ) : reps.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground rounded-xl border border-dashed">
          لا يوجد مندوبون بعد. أضف مستخدماً بدور «مندوب مبيعات» من الإعدادات، ثم خصّص له سيارة وهدفاً هنا.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {reps.map((r) => (
            <button key={r.id} type="button" onClick={() => setOpenId(r.id)}
              className="text-right rounded-xl border bg-card p-4 space-y-3 hover:border-primary hover:shadow-md transition-all">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-bold text-lg">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.car_name ? `السيارة: ${r.car_name}` : <span className="text-amber-600">لم تُخصَّص سيارة</span>}
                    {!r.is_active && <Badge variant="secondary" className="mr-2">معطّل</Badge>}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1"><Clock className="w-3 h-3" /> آخر بيع: {ago(r.period.last_sale_at)}</div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <Kpi label="المبيعات" value={formatMoney(num(r.period.sales))} />
                <Kpi label="المحصّل" value={formatMoney(num(r.period.collected))} tone="text-emerald-600" />
                <Kpi label="الديون عليه" value={formatMoney(num(r.period.debt))} tone={num(r.period.debt) > 0 ? "text-amber-600" : ""} />
                <Kpi label="الفواتير" value={String(r.period.orders)} />
              </div>
              <ProgressBar value={r.progress} />
            </button>
          ))}
        </div>
      )}

      <RepDialog id={openId} onClose={() => setOpenId(null)} start={start} end={end} />
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg bg-muted/50 p-2">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn("font-bold tabular-nums", tone)}>{value}</div>
    </div>
  );
}

function RepDialog({ id, onClose, start, end }: { id: string | null; onClose: () => void; start: string; end: string }) {
  const { toast } = useToast();
  const { features } = useFeatures();
  const { data, isLoading } = useRepDetail(id, start, end);
  const { data: cars = [] } = useCars(features.cars);
  const save = useSaveRepProfile();
  const [edit, setEdit] = useState<{ car: string; target: string; phone: string } | null>(null);

  useEffect(() => setEdit(null), [id]);

  const submit = async () => {
    if (!id || !edit) return;
    try {
      await save.mutateAsync({ id, data: { car: edit.car ? Number(edit.car) : null, monthly_target: edit.target || "0", phone: edit.phone } });
      toast({ title: "تم حفظ إعدادات المندوب" });
      setEdit(null);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشل الحفظ"), variant: "destructive" });
    }
  };

  const p: RepProfile | undefined = data?.profile;
  const chart = (data?.series ?? []).map((d) => ({ day: d.date.slice(5), sales: num(d.sales), collected: num(d.collected) }));

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{p?.name ?? "المندوب"}</DialogTitle></DialogHeader>
        {isLoading || !data || !p ? (
          <p className="py-10 text-center text-muted-foreground">جاري التحميل…</p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>الفترة: {formatDate(data.start)} – {formatDate(data.end)} · السيارة: {p.car_name || "—"} · الهدف الشهري: {formatMoney(num(data.target))} {p.phone && `· ${p.phone}`}</span>
              {!edit && (
                <Button variant="outline" size="sm" className="gap-1"
                  onClick={() => setEdit({ car: p.car ? String(p.car) : "", target: String(num(p.monthly_target) || ""), phone: p.phone })}>
                  <Pencil className="w-3.5 h-3.5" /> تعديل
                </Button>
              )}
            </div>

            {edit && (
              <div className="rounded-lg border p-3 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div className="space-y-1"><Label>السيارة</Label>
                  <SimpleSelect value={edit.car || "none"} onChange={(v) => setEdit({ ...edit, car: v === "none" ? "" : v })}
                    options={[{ value: "none", label: "بدون سيارة" }, ...cars.filter((c) => c.is_active).map((c) => ({ value: String(c.id), label: c.name }))]} />
                  {!features.cars && <p className="text-[11px] text-amber-600">فعّل ميزة «السيارات» من الإعدادات لتخصيص سيارة.</p>}
                </div>
                <div className="space-y-1"><Label>الهدف الشهري ($)</Label>
                  <Input type="number" min="0" value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })} /></div>
                <div className="space-y-1"><Label>الهاتف</Label>
                  <Input dir="ltr" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></div>
                <div className="flex gap-2">
                  <Button variant="brand" onClick={submit} disabled={save.isPending}>حفظ</Button>
                  <Button variant="outline" onClick={() => setEdit(null)}>إلغاء</Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
              <Kpi label="المبيعات" value={formatMoney(num(data.period.sales))} />
              <Kpi label="المحصّل" value={formatMoney(num(data.period.collected))} tone="text-emerald-600" />
              <Kpi label="الديون عليه الآن" value={formatMoney(num(data.period.debt))} tone={num(data.period.debt) > 0 ? "text-amber-600" : ""} />
              <Kpi label="الربح" value={formatMoney(num(data.period.profit))} />
              <Kpi label="العملاء" value={String(data.period.clients)} />
            </div>
            <ProgressBar value={data.progress} />

            <div className="rounded-xl border p-3">
              <div className="font-semibold mb-2 text-sm">المبيعات والتحصيل يومياً</div>
              {chart.every((d) => !d.sales && !d.collected) ? (
                <p className="py-8 text-center text-sm text-muted-foreground">لا توجد حركة في هذه الفترة.</p>
              ) : (
                <div className="h-56" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" fontSize={11} />
                      <YAxis fontSize={11} />
                      <Tooltip />
                      <Area type="monotone" dataKey="sales" name="مبيعات" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.15)" />
                      <Area type="monotone" dataKey="collected" name="تحصيل" stroke="#10b981" fill="#10b98122" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border overflow-hidden">
                <div className="p-3 font-semibold text-sm bg-muted/40">عملاؤه والديون</div>
                <table className="w-full text-sm">
                  <tbody>
                    {data.clients.length === 0 && <tr><td className="p-4 text-center text-muted-foreground">لا عملاء بعد.</td></tr>}
                    {data.clients.map((c, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-2">{c.name}</td>
                        <td className="p-2 text-left tabular-nums text-muted-foreground" dir="ltr">{formatMoney(num(c.total))}</td>
                        <td className={cn("p-2 text-left tabular-nums font-medium", num(c.debt) > 0 && "text-amber-600")} dir="ltr">{num(c.debt) > 0 ? formatMoney(num(c.debt)) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="rounded-xl border overflow-hidden">
                <div className="p-3 font-semibold text-sm bg-muted/40">مخزون سيارته</div>
                <table className="w-full text-sm">
                  <tbody>
                    {data.car_stock.length === 0 && <tr><td className="p-4 text-center text-muted-foreground">السيارة فارغة أو غير مخصّصة.</td></tr>}
                    {data.car_stock.map((s) => (
                      <tr key={s.product} className="border-t">
                        <td className="p-2">{s.name}</td>
                        <td className="p-2 text-left tabular-nums" dir="ltr">{num(s.quantity)} {s.unit}</td>
                        <td className="p-2 text-left tabular-nums text-muted-foreground" dir="ltr">{formatMoney(num(s.value_at_cost))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border overflow-hidden">
              <div className="p-3 font-semibold text-sm bg-muted/40">آخر فواتيره</div>
              <table className="w-full text-sm">
                <tbody>
                  {data.orders.length === 0 && <tr><td className="p-4 text-center text-muted-foreground">لا فواتير.</td></tr>}
                  {data.orders.map((o) => (
                    <tr key={o.id} className="border-t">
                      <td className="p-2 font-mono text-xs" dir="ltr">SO-{o.id}</td>
                      <td className="p-2">{o.client}</td>
                      <td className="p-2 text-muted-foreground">{formatDate(o.date)}</td>
                      <td className="p-2 text-left tabular-nums" dir="ltr">{formatMoney(num(o.total))}</td>
                      <td className={cn("p-2 text-left tabular-nums", num(o.remaining) > 0 && "text-amber-600")} dir="ltr">{num(o.remaining) > 0 ? `باقي ${formatMoney(num(o.remaining))}` : o.finalized ? "مدفوع" : "غير منتهية"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <DialogFooter><Button variant="outline" onClick={onClose}>إغلاق</Button></DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
