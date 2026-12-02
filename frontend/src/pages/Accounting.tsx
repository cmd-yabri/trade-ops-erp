import { Fragment, useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarCheck, ChevronDown, ChevronLeft, FilePlus2, Lock, Pencil, Plus, Scale, Trash2, Unlock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SimpleSelect } from "@/components/SimpleSelect";
import { useToast } from "@/hooks/use-toast";
import {
  useCloseYear,
  useDeleteEntry,
  useDeleteGLAccount,
  useEditYear,
  useGLAccounts,
  useJournal,
  useLedger,
  useReopenYear,
  useSaveEntry,
  useSaveGLAccount,
  useStatements,
  useTrialBalance,
  useYears,
  type GLAccount,
  type GLType,
  type StatementRow,
} from "@/hooks/useBookkeeping";
import { confirmMoneyAction } from "@/lib/confirmMoneyAction";
import { getErrorMessage } from "@/lib/errors";
import { cn, formatDate, formatMoney, todayLocal } from "@/lib/utils";

const TYPE_NAMES: Record<GLType, string> = {
  ASSET: "أصول",
  LIABILITY: "خصوم",
  EQUITY: "حقوق ملكية",
  INCOME: "إيرادات",
  EXPENSE: "مصاريف",
};

const num = (v: number | string | null | undefined) => Number(v ?? 0);
const money = (v: number | string) => (num(v) === 0 ? "—" : formatMoney(num(v)));
/** balance in the account's normal direction */
const normal = (a: GLAccount) => (a.debit_normal ? num(a.balance) : -num(a.balance));

export default function Accounting() {
  const { toast } = useToast();
  const { data: yearsData } = useYears();
  const years = yearsData?.years ?? [];
  const [yearId, setYearId] = useState<number | null>(null);
  const [tab, setTab] = useState("chart");
  const [ledgerFor, setLedgerFor] = useState<number | null>(null);

  useEffect(() => {
    if (yearId === null && yearsData) setYearId(yearsData.current ?? years[years.length - 1]?.id ?? null);
  }, [yearsData, yearId, years]);

  const year = years.find((y) => y.id === yearId) ?? null;
  const fail = (error: unknown, fallback = "فشلت العملية") =>
    toast({ title: "خطأ", description: getErrorMessage(error, fallback), variant: "destructive" });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground flex items-center gap-2">
            <Scale className="w-7 h-7 text-primary" /> المحاسبة
          </h1>
          <p className="text-muted-foreground mt-1">شجرة الحسابات، القيود، ميزان المراجعة، القوائم المالية والسنوات المالية.</p>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-sm">السنة المالية</Label>
          <SimpleSelect
            className="w-52"
            value={yearId ? String(yearId) : ""}
            onChange={(v) => setYearId(Number(v))}
            options={years.map((y) => ({ value: String(y.id), label: `${y.name}${y.is_closed ? " (مقفلة)" : ""}` }))}
          />
        </div>
      </div>
      {year && (
        <p className="text-sm text-muted-foreground">
          من {formatDate(year.start)} إلى {formatDate(year.end)}{" "}
          {year.is_closed && <Badge variant="secondary" className="mr-2 gap-1"><Lock className="w-3 h-3" /> مقفلة</Badge>}
        </p>
      )}

      <Tabs value={tab} onValueChange={setTab} dir="rtl">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="chart">شجرة الحسابات</TabsTrigger>
          <TabsTrigger value="journal">دفتر اليومية</TabsTrigger>
          <TabsTrigger value="ledger">دفتر الأستاذ</TabsTrigger>
          <TabsTrigger value="trial">ميزان المراجعة</TabsTrigger>
          <TabsTrigger value="statements">القوائم المالية</TabsTrigger>
          <TabsTrigger value="years">السنوات المالية</TabsTrigger>
        </TabsList>
        <TabsContent value="chart" className="mt-4">
          <ChartTab yearId={yearId} fail={fail} onLedger={(id) => { setLedgerFor(id); setTab("ledger"); }} />
        </TabsContent>
        <TabsContent value="journal" className="mt-4">
          <JournalTab yearId={yearId} fail={fail} locked={!!year?.is_closed} />
        </TabsContent>
        <TabsContent value="ledger" className="mt-4">
          <LedgerTab yearId={yearId} account={ledgerFor} setAccount={setLedgerFor} />
        </TabsContent>
        <TabsContent value="trial" className="mt-4">
          <TrialTab yearId={yearId} />
        </TabsContent>
        <TabsContent value="statements" className="mt-4">
          <StatementsTab yearId={yearId} />
        </TabsContent>
        <TabsContent value="years" className="mt-4">
          <YearsTab fail={fail} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
type Fail = (error: unknown, fallback?: string) => void;

function ChartTab({ yearId, fail, onLedger }: { yearId: number | null; fail: Fail; onLedger: (id: number) => void }) {
  const { toast } = useToast();
  const { data: accounts = [], isLoading } = useGLAccounts(yearId);
  const save = useSaveGLAccount();
  const remove = useDeleteGLAccount();
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [form, setForm] = useState<{ id?: number; code: string; name: string; type: GLType; parent: string; is_active: boolean } | null>(null);

  const children = useMemo(() => {
    const map = new Map<number | null, GLAccount[]>();
    accounts.forEach((a) => map.set(a.parent, [...(map.get(a.parent) ?? []), a]));
    return map;
  }, [accounts]);

  const rows: { a: GLAccount; depth: number }[] = [];
  const walk = (parent: number | null, depth: number) =>
    (children.get(parent) ?? []).forEach((a) => {
      rows.push({ a, depth });
      if (open[a.id] !== false) walk(a.id, depth + 1);
    });
  walk(null, 0);

  const submit = async () => {
    if (!form) return;
    if (!form.code.trim() || !form.name.trim()) {
      toast({ title: "خطأ", description: "الرمز والاسم مطلوبان.", variant: "destructive" });
      return;
    }
    try {
      await save.mutateAsync({
        id: form.id,
        data: { code: form.code.trim(), name: form.name.trim(), type: form.type, parent: form.parent ? Number(form.parent) : null, is_active: form.is_active },
      });
      toast({ title: form.id ? "تم تحديث الحساب" : "تمت إضافة الحساب" });
      setForm(null);
    } catch (error) {
      fail(error, "فشل الحفظ");
    }
  };

  const del = async (a: GLAccount) => {
    if (!await confirmMoneyAction(`حذف الحساب ${a.code} ${a.name}؟`)) return;
    try {
      await remove.mutateAsync(a.id);
      toast({ title: "تم الحذف" });
    } catch (error) {
      fail(error, "تعذر الحذف");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-muted-foreground">
          الحسابات الرئيسية تجمع أرصدة فروعها. القيود التلقائية (مبيعات، مشتريات، دفعات، مصاريف…) تُرحَّل إلى حسابات النظام، ويمكنك تغيير أسمائها.
        </p>
        <Button variant="brand" className="gap-2" onClick={() => setForm({ code: "", name: "", type: "EXPENSE", parent: "", is_active: true })}>
          <Plus className="w-4 h-4" /> حساب جديد
        </Button>
      </div>
      <div className="rounded-xl border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-muted-foreground">
            <tr>
              <th className="text-right p-3 w-24">الرمز</th>
              <th className="text-right p-3">الحساب</th>
              <th className="text-right p-3 w-28">النوع</th>
              <th className="text-left p-3 w-36">الرصيد</th>
              <th className="p-3 w-36" />
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">جاري التحميل…</td></tr>
            ) : (
              rows.map(({ a, depth }) => (
                <tr key={a.id} className={cn("border-t", !a.is_active && "opacity-50", a.is_group && "bg-muted/30 font-semibold")}>
                  <td className="p-3 font-mono" dir="ltr">{a.code}</td>
                  <td className="p-3">
                    <span style={{ paddingRight: depth * 20 }} className="inline-flex items-center gap-1">
                      {a.is_group ? (
                        <button type="button" onClick={() => setOpen({ ...open, [a.id]: open[a.id] === false })} className="text-muted-foreground">
                          {open[a.id] === false ? <ChevronLeft className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      ) : <span className="w-4" />}
                      {a.name}
                      {a.system_key && <span title="حساب يستخدمه النظام" className="text-[10px] text-primary">●</span>}
                    </span>
                  </td>
                  <td className="p-3 text-muted-foreground">{TYPE_NAMES[a.type]}</td>
                  <td className="p-3 text-left tabular-nums" dir="ltr">{money(normal(a))}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      {!a.is_group && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" title="دفتر الأستاذ" onClick={() => onLedger(a.id)}>
                          <BookOpen className="w-4 h-4" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="إضافة حساب فرعي"
                        onClick={() => setForm({ code: "", name: "", type: a.type, parent: String(a.id), is_active: true })}>
                        <Plus className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8" title="تعديل"
                        onClick={() => setForm({ id: a.id, code: a.code, name: a.name, type: a.type, parent: a.parent ? String(a.parent) : "", is_active: a.is_active })}>
                        <Pencil className="w-4 h-4" />
                      </Button>
                      {!a.system_key && !a.is_group && (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="حذف" onClick={() => del(a)}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{form?.id ? "تعديل حساب" : "حساب جديد"}</DialogTitle></DialogHeader>
          {form && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1"><Label>الرمز</Label>
                  <Input dir="ltr" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></div>
                <div className="space-y-1 col-span-2"><Label>الاسم</Label>
                  <Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>النوع</Label>
                  <SimpleSelect value={form.type} disabled={!!form.parent}
                    onChange={(v) => setForm({ ...form, type: v as GLType })}
                    options={(Object.keys(TYPE_NAMES) as GLType[]).map((t) => ({ value: t, label: TYPE_NAMES[t] }))} /></div>
                <div className="space-y-1"><Label>الحساب الأب</Label>
                  <SimpleSelect value={form.parent || "none"}
                    onChange={(v) => {
                      const p = accounts.find((a) => String(a.id) === v);
                      setForm({ ...form, parent: v === "none" ? "" : v, type: p ? p.type : form.type });
                    }}
                    options={[{ value: "none", label: "— رئيسي —" },
                      ...accounts.filter((a) => a.id !== form.id).map((a) => ({ value: String(a.id), label: `${a.code} ${a.name}` }))]} /></div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> فعّال
              </label>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>إلغاء</Button>
                <Button type="submit" variant="brand" disabled={save.isPending}>حفظ</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function JournalTab({ yearId, fail, locked }: { yearId: number | null; fail: Fail; locked: boolean }) {
  const { toast } = useToast();
  const { data, isLoading } = useJournal(yearId);
  const { data: accounts = [] } = useGLAccounts(yearId);
  const saveEntry = useSaveEntry();
  const delEntry = useDeleteEntry();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "AUTO" | "MANUAL">("all");
  const [dlg, setDlg] = useState<{ date: string; memo: string; lines: { account: string; debit: string; credit: string }[] } | null>(null);

  const leaves = accounts.filter((a) => !a.is_group && a.is_active);
  const entries = (data?.entries ?? []).filter((e) => filter === "all" || (filter === "MANUAL" ? e.kind !== "AUTO" : e.kind === "AUTO"));
  const debit = dlg ? dlg.lines.reduce((s, l) => s + num(l.debit), 0) : 0;
  const credit = dlg ? dlg.lines.reduce((s, l) => s + num(l.credit), 0) : 0;
  const balanced = !!dlg && debit > 0 && Math.abs(debit - credit) < 0.005;

  const submit = async () => {
    if (!dlg) return;
    try {
      await saveEntry.mutateAsync({
        date: dlg.date,
        memo: dlg.memo,
        lines: dlg.lines.filter((l) => l.account).map((l) => ({ account: Number(l.account), debit: l.debit || "0", credit: l.credit || "0" })),
      });
      toast({ title: "تم حفظ القيد" });
      setDlg(null);
    } catch (error) {
      fail(error, "فشل حفظ القيد");
    }
  };

  const del = async (id: number) => {
    if (!await confirmMoneyAction("حذف هذا القيد اليدوي؟")) return;
    try {
      await delEntry.mutateAsync(id);
    } catch (error) {
      fail(error, "تعذر الحذف");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <div className="flex gap-1">
          {([["all", "الكل"], ["AUTO", "تلقائية"], ["MANUAL", "يدوية"]] as const).map(([k, label]) => (
            <Button key={k} size="sm" variant={filter === k ? "brand" : "outline"} onClick={() => setFilter(k)}>{label}</Button>
          ))}
        </div>
        <Button variant="brand" className="gap-2" disabled={locked}
          onClick={() => setDlg({ date: todayLocal(), memo: "", lines: [{ account: "", debit: "", credit: "" }, { account: "", debit: "", credit: "" }] })}>
          <FilePlus2 className="w-4 h-4" /> قيد يدوي
        </Button>
      </div>
      {data?.warnings?.map((w) => (
        <div key={w} className="rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-sm p-3">{w}</div>
      ))}
      <div className="rounded-xl border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-muted-foreground">
            <tr>
              <th className="text-right p-3 w-28">التاريخ</th>
              <th className="text-right p-3 w-24">القيد</th>
              <th className="text-right p-3">البيان</th>
              <th className="text-left p-3 w-32">المبلغ</th>
              <th className="p-3 w-12" />
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">جاري التحميل…</td></tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-muted-foreground">لا توجد قيود في هذه السنة.</td></tr>
            ) : (
              entries.map((e) => (
                <Fragment key={e.number}>
                  <tr className="border-t cursor-pointer hover:bg-muted/30" onClick={() => setExpanded(expanded === e.number ? null : e.number)}>
                    <td className="p-3">{formatDate(e.date)}</td>
                    <td className="p-3 font-mono text-xs" dir="ltr">{e.ref}</td>
                    <td className="p-3">
                      {e.memo} {e.kind === "MANUAL" && <Badge variant="outline" className="mr-1">يدوي</Badge>}
                      {e.kind === "CLOSING" && <Badge variant="secondary" className="mr-1">إقفال</Badge>}
                    </td>
                    <td className="p-3 text-left tabular-nums" dir="ltr">{formatMoney(e.lines.reduce((s, l) => s + num(l.debit), 0))}</td>
                    <td className="p-3">
                      {e.manual_id && e.kind === "MANUAL" && !locked && (
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={(ev) => { ev.stopPropagation(); del(e.manual_id!); }}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                  {expanded === e.number && (
                    <tr className="bg-muted/20">
                      <td colSpan={5} className="px-6 py-2">
                        {e.lines.map((l, i) => (
                          <div key={i} className="flex justify-between py-0.5 text-sm">
                            <span className={num(l.credit) > 0 ? "pr-8 text-muted-foreground" : ""}>{l.account_name}</span>
                            <span className="tabular-nums" dir="ltr">
                              {num(l.debit) > 0 ? `مدين ${formatMoney(num(l.debit))}` : `دائن ${formatMoney(num(l.credit))}`}
                            </span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!dlg} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>قيد يدوي</DialogTitle></DialogHeader>
          {dlg && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (balanced) submit(); }}>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1"><Label>التاريخ</Label>
                  <Input type="date" value={dlg.date} onChange={(e) => setDlg({ ...dlg, date: e.target.value })} /></div>
                <div className="space-y-1 col-span-2"><Label>البيان</Label>
                  <Input value={dlg.memo} onChange={(e) => setDlg({ ...dlg, memo: e.target.value })} /></div>
              </div>
              <div className="space-y-2">
                {dlg.lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[1fr_110px_110px_auto] gap-2 items-end">
                    <SimpleSelect value={l.account} placeholder="اختر الحساب"
                      onChange={(v) => setDlg({ ...dlg, lines: dlg.lines.map((x, j) => (j === i ? { ...x, account: v } : x)) })}
                      options={leaves.map((a) => ({ value: String(a.id), label: `${a.code} ${a.name}` }))} />
                    <Input type="number" min="0" step="0.01" placeholder="مدين" value={l.debit}
                      onChange={(e) => setDlg({ ...dlg, lines: dlg.lines.map((x, j) => (j === i ? { ...x, debit: e.target.value, credit: e.target.value ? "" : x.credit } : x)) })} />
                    <Input type="number" min="0" step="0.01" placeholder="دائن" value={l.credit}
                      onChange={(e) => setDlg({ ...dlg, lines: dlg.lines.map((x, j) => (j === i ? { ...x, credit: e.target.value, debit: e.target.value ? "" : x.debit } : x)) })} />
                    <Button type="button" variant="ghost" size="icon" className="text-destructive" disabled={dlg.lines.length <= 2}
                      onClick={() => setDlg({ ...dlg, lines: dlg.lines.filter((_, j) => j !== i) })}>
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" className="gap-1"
                  onClick={() => setDlg({ ...dlg, lines: [...dlg.lines, { account: "", debit: "", credit: "" }] })}>
                  <Plus className="w-4 h-4" /> سطر
                </Button>
              </div>
              <div className={cn("flex justify-between rounded-lg p-3 text-sm", balanced ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>
                <span>المدين {formatMoney(debit)} · الدائن {formatMoney(credit)}</span>
                <span>{balanced ? "القيد متوازن" : `الفرق ${formatMoney(Math.abs(debit - credit))}`}</span>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDlg(null)}>إلغاء</Button>
                <Button type="submit" variant="brand" disabled={!balanced || !dlg.memo.trim() || saveEntry.isPending}>حفظ القيد</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function LedgerTab({ yearId, account, setAccount }: { yearId: number | null; account: number | null; setAccount: (id: number | null) => void }) {
  const { data: accounts = [] } = useGLAccounts(yearId);
  const { data: ledger, isLoading } = useLedger(account, yearId);
  return (
    <div className="space-y-3">
      <div className="max-w-sm">
        <Label className="text-sm">الحساب</Label>
        <SimpleSelect value={account ? String(account) : ""} placeholder="اختر حساباً لعرض كشفه"
          onChange={(v) => setAccount(Number(v))}
          options={accounts.map((a) => ({ value: String(a.id), label: `${a.code} ${a.name}` }))} />
      </div>
      {!account ? (
        <p className="py-10 text-center text-muted-foreground rounded-xl border border-dashed">اختر حساباً (أو اضغط أيقونة الدفتر في شجرة الحسابات).</p>
      ) : isLoading || !ledger ? (
        <p className="py-10 text-center text-muted-foreground">جاري التحميل…</p>
      ) : (
        <div className="rounded-xl border bg-card overflow-hidden">
          <div className="p-3 font-semibold border-b bg-muted/40">{ledger.account.code} {ledger.account.name}</div>
          <table className="w-full text-sm">
            <thead className="text-muted-foreground bg-muted/30">
              <tr>
                <th className="text-right p-3 w-28">التاريخ</th>
                <th className="text-right p-3 w-24">المرجع</th>
                <th className="text-right p-3">البيان</th>
                <th className="text-left p-3 w-28">مدين</th>
                <th className="text-left p-3 w-28">دائن</th>
                <th className="text-left p-3 w-32">الرصيد</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t bg-muted/20"><td colSpan={5} className="p-3">رصيد افتتاحي</td><td className="p-3 text-left tabular-nums" dir="ltr">{formatMoney(num(ledger.opening))}</td></tr>
              {ledger.rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">لا حركات.</td></tr>}
              {ledger.rows.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="p-3">{formatDate(r.date)}</td>
                  <td className="p-3 font-mono text-xs" dir="ltr">{r.ref}</td>
                  <td className="p-3">{r.memo}</td>
                  <td className="p-3 text-left tabular-nums" dir="ltr">{money(r.debit)}</td>
                  <td className="p-3 text-left tabular-nums" dir="ltr">{money(r.credit)}</td>
                  <td className="p-3 text-left tabular-nums font-medium" dir="ltr">{formatMoney(num(r.balance))}</td>
                </tr>
              ))}
              <tr className="border-t bg-muted/40 font-semibold"><td colSpan={5} className="p-3">الرصيد الختامي</td><td className="p-3 text-left tabular-nums" dir="ltr">{formatMoney(num(ledger.closing))}</td></tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function TrialTab({ yearId }: { yearId: number | null }) {
  const { data, isLoading } = useTrialBalance(yearId);
  const [all, setAll] = useState(false);
  if (isLoading || !data) return <p className="py-10 text-center text-muted-foreground">جاري التحميل…</p>;
  const rows = data.rows.filter((r) => all || num(r.debit) || num(r.credit));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> إظهار الحسابات الصفرية</label>
        <Badge variant={data.balanced ? "secondary" : "destructive"}>{data.balanced ? "الميزان متوازن" : "الميزان غير متوازن!"}</Badge>
      </div>
      <div className="rounded-xl border bg-card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-muted-foreground">
            <tr><th className="text-right p-3 w-24">الرمز</th><th className="text-right p-3">الحساب</th><th className="text-left p-3 w-36">مدين</th><th className="text-left p-3 w-36">دائن</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4} className="p-8 text-center text-muted-foreground">لا توجد حركات بعد.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={cn("border-t", r.is_group && "bg-muted/30 font-semibold")}>
                <td className="p-3 font-mono" dir="ltr">{r.code}</td>
                <td className="p-3">{r.name}</td>
                <td className="p-3 text-left tabular-nums" dir="ltr">{money(r.debit)}</td>
                <td className="p-3 text-left tabular-nums" dir="ltr">{money(r.credit)}</td>
              </tr>
            ))}
            <tr className="border-t-2 bg-muted/50 font-bold">
              <td className="p-3" colSpan={2}>المجموع (الحسابات الفرعية)</td>
              <td className="p-3 text-left tabular-nums" dir="ltr">{formatMoney(num(data.debit_total))}</td>
              <td className="p-3 text-left tabular-nums" dir="ltr">{formatMoney(num(data.credit_total))}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function Section({ title, rows, total, totalLabel }: { title: string; rows: StatementRow[]; total: number | string; totalLabel: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <h3 className="font-semibold mb-2">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-muted-foreground py-2">لا يوجد.</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex justify-between py-1 text-sm">
          <span>{r.name}</span><span className="tabular-nums" dir="ltr">{formatMoney(num(r.amount))}</span>
        </div>
      ))}
      <div className="flex justify-between border-t mt-2 pt-2 font-bold"><span>{totalLabel}</span><span className="tabular-nums" dir="ltr">{formatMoney(num(total))}</span></div>
    </div>
  );
}

function StatementsTab({ yearId }: { yearId: number | null }) {
  const { data, isLoading } = useStatements(yearId);
  if (isLoading || !data) return <p className="py-10 text-center text-muted-foreground">جاري التحميل…</p>;
  const { income_statement: is, balance_sheet: bs, stock_check: sc } = data;
  const profit = num(is.net_profit);
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold mb-3">قائمة الدخل</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Section title="الإيرادات" rows={is.income} total={is.income_total} totalLabel="إجمالي الإيرادات" />
          <Section title="المصاريف" rows={is.expenses} total={is.expense_total} totalLabel="إجمالي المصاريف" />
        </div>
        <div className={cn("mt-3 rounded-xl p-4 flex justify-between font-bold text-lg", profit >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}>
          <span>{profit >= 0 ? "صافي الربح" : "صافي الخسارة"}</span><span dir="ltr">{formatMoney(profit)}</span>
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold">الميزانية العمومية</h2>
          <Badge variant={bs.balanced ? "secondary" : "destructive"}>{bs.balanced ? "الأصول = الخصوم + حقوق الملكية" : "الميزانية غير متوازنة"}</Badge>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Section title="الأصول" rows={bs.assets} total={bs.asset_total} totalLabel="إجمالي الأصول" />
          <div className="space-y-4">
            <Section title="الخصوم" rows={bs.liabilities} total={bs.liability_total} totalLabel="إجمالي الخصوم" />
            <Section title="حقوق الملكية" rows={[...bs.equity, { id: -1, code: "", name: "أرباح السنة الحالية", amount: bs.profit }]} total={bs.equity_total} totalLabel="إجمالي حقوق الملكية" />
          </div>
        </div>
      </div>
      <div className={cn("rounded-xl border p-4 text-sm", num(sc.difference) === 0 ? "bg-card" : "border-amber-300 bg-amber-50 text-amber-900")}>
        <b>مطابقة المخزون:</b> قيمة المخزون الفعلية {formatMoney(num(sc.actual))} · في الدفاتر {formatMoney(num(sc.book))}
        {num(sc.difference) !== 0 && (
          <span> · الفرق {formatMoney(num(sc.difference))}. يحدث عادةً بعد تصحيح جرد أو تلف، فهذه التعديلات تغيّر المخزون الفعلي دون قيد محاسبي؛ سجّل قيداً يدوياً إن أردت تسويتها.</span>
        )}
      </div>
      {data.warnings.map((w) => <div key={w} className="rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-sm p-3">{w}</div>)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
function YearsTab({ fail }: { fail: Fail }) {
  const { toast } = useToast();
  const { data } = useYears();
  const years = data?.years ?? [];
  const close = useCloseYear();
  const reopen = useReopenYear();
  const edit = useEditYear();
  const [dates, setDates] = useState<{ id: number; start: string; end: string } | null>(null);
  const today = todayLocal();
  const firstOpenId = years.find((y) => !y.is_closed)?.id;
  const lastClosedId = [...years].reverse().find((y) => y.is_closed)?.id;
  const anyClosed = years.some((y) => y.is_closed);

  const doClose = async (id: number, name: string) => {
    if (!await confirmMoneyAction(
      `إقفال السنة المالية ${name}؟ سيُرحَّل صافي ربحها إلى الأرباح المرحّلة، وتُفتح سنة جديدة، ويُمنع تسجيل أي مستند بتاريخ داخل السنة المقفلة (يمكنك إعادة فتحها لاحقاً).`,
    )) return;
    try {
      const res = await close.mutateAsync(id);
      toast({ title: `تم إقفال السنة ${name}`, description: `صافي الربح المرحَّل: ${formatMoney(num(res.profit))}` });
    } catch (error) {
      fail(error, "تعذر الإقفال");
    }
  };
  const doReopen = async (id: number, name: string) => {
    if (!await confirmMoneyAction(`إعادة فتح السنة ${name}؟ سيُحذف قيد الإقفال.`)) return;
    try {
      await reopen.mutateAsync(id);
      toast({ title: `أُعيد فتح السنة ${name}` });
    } catch (error) {
      fail(error, "تعذر إعادة الفتح");
    }
  };
  const saveDates = async () => {
    if (!dates) return;
    try {
      await edit.mutateAsync(dates);
      toast({ title: "تم تعديل تواريخ السنة" });
      setDates(null);
    } catch (error) {
      fail(error, "تعذر التعديل");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        إقفال السنة يرحّل ربحها (أو خسارتها) إلى الأرباح المرحّلة ويصفّر حسابات الإيرادات والمصاريف للسنة التالية، وتبقى أرصدة الأصول والخصوم كما هي.
        لا يمكن إقفال سنة قبل انتهائها، ولا قبل إقفال السنوات الأقدم.
      </p>
      <div className="space-y-3">
        {years.map((y) => (
          <div key={y.id} className="rounded-xl border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-primary" /> {y.name}
                {y.is_closed ? <Badge variant="secondary" className="gap-1"><Lock className="w-3 h-3" /> مقفلة</Badge> : <Badge variant="outline">مفتوحة</Badge>}
              </div>
              <div className="text-sm text-muted-foreground mt-1">
                من {formatDate(y.start)} إلى {formatDate(y.end)}
                {y.is_closed && y.closing_profit !== null && <> · الربح المرحَّل {formatMoney(num(y.closing_profit))}</>}
              </div>
            </div>
            <div className="flex gap-2">
              {!y.is_closed && y.id === years[0]?.id && !anyClosed && (
                <Button variant="outline" size="sm" onClick={() => setDates({ id: y.id, start: y.start, end: y.end })}>تعديل التواريخ</Button>
              )}
              {!y.is_closed && y.id === firstOpenId && (
                <Button variant="brand" size="sm" className="gap-1" disabled={y.end >= today || close.isPending} onClick={() => doClose(y.id, y.name)}
                  title={y.end >= today ? "لا يمكن إقفال سنة لم تنتهِ" : ""}>
                  <Lock className="w-4 h-4" /> إقفال السنة
                </Button>
              )}
              {y.is_closed && y.id === lastClosedId && (
                <Button variant="outline" size="sm" className="gap-1" disabled={reopen.isPending} onClick={() => doReopen(y.id, y.name)}>
                  <Unlock className="w-4 h-4" /> إعادة فتح
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>

      <Dialog open={!!dates} onOpenChange={(o) => !o && setDates(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>تواريخ السنة المالية الأولى</DialogTitle></DialogHeader>
          {dates && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">مثلاً سنة مالية من 1 تموز إلى 30 حزيران. تُعاد جدولة السنوات التالية تلقائياً.</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>البداية</Label><Input type="date" value={dates.start} onChange={(e) => setDates({ ...dates, start: e.target.value })} /></div>
                <div className="space-y-1"><Label>النهاية</Label><Input type="date" value={dates.end} onChange={(e) => setDates({ ...dates, end: e.target.value })} /></div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDates(null)}>إلغاء</Button>
                <Button variant="brand" onClick={saveDates} disabled={edit.isPending}>حفظ</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
