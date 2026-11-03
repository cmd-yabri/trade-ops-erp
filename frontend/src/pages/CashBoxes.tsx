import { useState } from "react";
import { ArrowDownCircle, ArrowUpCircle, ArrowLeftRight, Loader2, Pencil, Smartphone, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useBoxEntry, useBoxStatement, useBoxes, useEditBoxMovement, useExchange, useExchanges, useWalletTransfer } from "@/hooks/useModules";
import { useFeatures } from "@/contexts/FeaturesContext";
import { useAuth } from "@/contexts/AuthContext";
import { getErrorMessage } from "@/lib/errors";
import { cn, formatDate, formatMoney, round2 } from "@/lib/utils";
import { lastRate } from "@/components/MoneyEntry";
import { BoxMovement, Currency, PayMethod } from "@/types/modules";
import { confirmMoneyAction } from "@/lib/confirmMoneyAction";
import { usePagination } from "@/hooks/usePagination";
import { TablePagination } from "@/components/TablePagination";

const FLAG: Record<Currency, string> = { USD: "$", SYP: "ل.س" };
const METHODS: PayMethod[] = ["CASH", "SHAMCASH"];
const METHOD_TITLE: Record<PayMethod, string> = { CASH: "الصندوق النقدي", SHAMCASH: "شام كاش" };
const boxName = (m: PayMethod, c: Currency) =>
  m === "CASH" ? (c === "USD" ? "صندوق الدولار" : "صندوق الليرة") : `شام كاش - ${c === "USD" ? "دولار" : "ليرة"}`;

export default function CashBoxes() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const { features } = useFeatures();
  const enabled = features.money_boxes && isAdmin;
  const methods = features.shamcash ? METHODS : METHODS.filter((m) => m === "CASH");
  const { data: boxes = [] } = useBoxes(enabled);
  const { data: swaps = [] } = useExchanges(enabled);
  const addEntry = useBoxEntry();
  const editMovement = useEditBoxMovement();
  const exchange = useExchange();
  const walletTransfer = useWalletTransfer();

  const [view, setView] = useState<{ method: PayMethod; currency: Currency }>({ method: "CASH", currency: "USD" });
  const { data: statement = [] } = useBoxStatement(view.currency, view.method, enabled);
  const pager = usePagination(statement, 15, view.method + "|" + view.currency);

  const [entry, setEntry] = useState<{ method: PayMethod; currency: Currency; kind: "DEPOSIT" | "WITHDRAWAL" } | null>(null);
  const [entryAmount, setEntryAmount] = useState("");
  const [entryNote, setEntryNote] = useState("");
  const [editingMovement, setEditingMovement] = useState<BoxMovement | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editRate, setEditRate] = useState("");

  const [swapOpen, setSwapOpen] = useState(false);
  const [swapMethod, setSwapMethod] = useState<PayMethod>("CASH");

  const [moveOpen, setMoveOpen] = useState(false);
  const [moveCurrency, setMoveCurrency] = useState<Currency>("USD");
  const [moveFrom, setMoveFrom] = useState<PayMethod>("CASH");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveNote, setMoveNote] = useState("");
  const [swapFrom, setSwapFrom] = useState<Currency>("SYP");
  const [swapAmount, setSwapAmount] = useState("");
  const [swapRate, setSwapRate] = useState("");

  if (!features.money_boxes) {
    return <p className="text-muted-foreground">ميزة الصناديق غير مفعّلة. فعّلها من الإعدادات.</p>;
  }
  if (!isAdmin) {
    return <p className="text-muted-foreground">هذه الصفحة للمدير فقط.</p>;
  }

  const balanceOf = (c: Currency, m: PayMethod = "CASH") => boxes.find((b) => b.currency === c && b.method === m)?.balance ?? 0;
  const moveTo: PayMethod = moveFrom === "CASH" ? "SHAMCASH" : "CASH";
  const moveAmountNum = parseFloat(moveAmount);
  const swapTo: Currency = swapFrom === "SYP" ? "USD" : "SYP";
  const amountNum = parseFloat(swapAmount);
  const rateNum = parseFloat(swapRate);
  const swapResult =
    Number.isFinite(amountNum) && Number.isFinite(rateNum) && amountNum > 0 && rateNum > 0
      ? round2(swapFrom === "SYP" ? amountNum / rateNum : amountNum * rateNum)
      : 0;

  const openSwap = (from: Currency, method: PayMethod = "CASH") => {
    setSwapMethod(method);
    setSwapFrom(from);
    setSwapAmount("");
    setSwapRate(lastRate());
    setSwapOpen(true);
  };

  const handleSwap = async () => {
    if (!await confirmMoneyAction(
      `تحويل ${formatMoney(amountNum, swapFrom)} من ${boxName(swapMethod, swapFrom)} إلى ${formatMoney(swapResult, swapTo)} (${boxName(swapMethod, swapTo)}) بسعر ${swapRate} ل.س لكل دولار؟`,
    )) return;
    try {
      const res = await exchange.mutateAsync({ from_currency: swapFrom, from_amount: swapAmount, rate: swapRate, method: swapMethod });
      try {
        localStorage.setItem("last_syp_rate", swapRate);
      } catch {
        /* ignore */
      }
      toast({ title: "تم التحويل", description: `تمت إضافة ${formatMoney(res.to_amount, res.to_currency)} إلى ${boxName(swapMethod, res.to_currency)}` });
      setSwapOpen(false);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشل التحويل"), variant: "destructive" });
    }
  };

  const handleEntry = async () => {
    if (!entry) return;
    if (!await confirmMoneyAction(
      `${entry.kind === "DEPOSIT" ? "إيداع في" : "سحب من"} ${boxName(entry.method, entry.currency)}: ${formatMoney(parseFloat(entryAmount), entry.currency)}${entryNote.trim() ? `\nالبيان: ${entryNote.trim()}` : ""}`,
    )) return;
    try {
      await addEntry.mutateAsync({ currency: entry.currency, method: entry.method, kind: entry.kind, amount: entryAmount, note: entryNote });
      toast({ title: entry.kind === "DEPOSIT" ? "تم الإيداع" : "تم السحب" });
      setEntry(null);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشلت العملية"), variant: "destructive" });
    }
  };

  const handleMove = async () => {
    if (!await confirmMoneyAction(
      `تحويل ${formatMoney(moveAmountNum, moveCurrency)} من ${METHOD_TITLE[moveFrom]} إلى ${METHOD_TITLE[moveTo]}؟${moveNote.trim() ? `\nالبيان: ${moveNote.trim()}` : ""}`,
    )) return;
    try {
      await walletTransfer.mutateAsync({ currency: moveCurrency, from_method: moveFrom, to_method: moveTo, amount: moveAmount, note: moveNote });
      toast({ title: "تم التحويل", description: `${formatMoney(moveAmountNum, moveCurrency)} من ${METHOD_TITLE[moveFrom]} إلى ${METHOD_TITLE[moveTo]}` });
      setMoveOpen(false);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشل التحويل"), variant: "destructive" });
    }
  };

  const openMovementEdit = (movement: BoxMovement) => {
    setEditingMovement(movement);
    setEditAmount(Number(movement.edit_amount ?? Math.abs(movement.amount)).toFixed(2));
    setEditDate(movement.date);
    setEditNote(movement.edit_note || "");
    setEditRate(movement.edit_rate ? String(movement.edit_rate) : lastRate());
  };

  const handleMovementEdit = async () => {
    if (!editingMovement) return;
    const amount = Number(editAmount);
    const rate = Number(editRate);
    if (!Number.isFinite(amount) || amount <= 0 || (view.currency === "SYP" && (!Number.isFinite(rate) || rate <= 0))) return;
    const before = formatMoney(Math.abs(editingMovement.amount), view.currency);
    const after = formatMoney(amount, view.currency);
    if (!await confirmMoneyAction(
      `تعديل حركة الصندوق؟\nمن ${before} إلى ${after}\nالتاريخ: ${formatDate(editDate)}`,
    )) return;
    try {
      await editMovement.mutateAsync({
        ref: editingMovement.ref,
        currency: view.currency,
        amount: editAmount,
        date: editDate,
        note: editNote,
        rate: view.currency === "SYP" ? editRate : undefined,
      });
      toast({ title: "تم تعديل حركة الصندوق" });
      setEditingMovement(null);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشل تعديل الحركة"), variant: "destructive" });
    }
  };

  const accent = (m: PayMethod) =>
    m === "CASH"
      ? { ring: "border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20", icon: "bg-emerald-100 text-emerald-700", text: "text-emerald-700" }
      : { ring: "border-violet-300 bg-violet-50/60 dark:bg-violet-950/20", icon: "bg-violet-100 text-violet-700", text: "text-violet-700" };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold text-foreground">الصناديق</h1>
          <p className="text-muted-foreground mt-1">{features.shamcash ? "الصندوق النقدي وشام كاش، لكل منهما رصيد بالدولار ورصيد بالليرة السورية" : "الصندوق النقدي برصيد بالدولار ورصيد بالليرة السورية"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {features.shamcash && (
            <Button variant="brand" onClick={() => { setMoveCurrency("USD"); setMoveFrom("CASH"); setMoveAmount(""); setMoveNote(""); setMoveOpen(true); }}>
              <ArrowLeftRight className="w-4 h-4 ml-2" /> نقد ⇄ شام كاش
            </Button>
          )}
          <Button variant="outline" onClick={() => openSwap("SYP", view.method)}>
            <ArrowLeftRight className="w-4 h-4 ml-2" /> دولار ⇄ ليرة
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {methods.map((m) => (
          <section key={m} className="space-y-2">
            <h2 className={cn("text-sm font-semibold flex items-center gap-2", accent(m).text)}>
              {m === "CASH" ? <Wallet className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
              {METHOD_TITLE[m]}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(["USD", "SYP"] as Currency[]).map((c) => {
                const box = boxes.find((b) => b.currency === c && b.method === m);
                const selected = view.method === m && view.currency === c;
                return (
                  <div
                    key={c}
                    className={cn(
                      "rounded-xl p-4 border-2 cursor-pointer transition-all hover:shadow-md",
                      selected ? accent(m).ring : "border-border bg-card",
                    )}
                    onClick={() => {
                      setView({ method: m, currency: c });
                      document.getElementById("box-statement")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-muted-foreground">{c === "USD" ? "دولار" : "ليرة سورية"}</span>
                      <span className={cn("p-1.5 rounded-lg", accent(m).icon)}>
                        {m === "CASH" ? <Wallet className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                      </span>
                    </div>
                    <p className={cn("text-2xl font-bold tabular-nums", (box?.balance ?? 0) < 0 && "text-destructive")}>
                      {formatMoney(box?.balance ?? 0, c)}
                    </p>
                    <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                      <span className="text-green-600">↓ {formatMoney(box?.total_in ?? 0, c)}</span>
                      <span className="text-destructive">↑ {formatMoney(box?.total_out ?? 0, c)}</span>
                    </div>
                    <div className="flex gap-1.5 mt-3" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="outline" className="flex-1 px-2" onClick={() => { setEntry({ method: m, currency: c, kind: "DEPOSIT" }); setEntryAmount(""); setEntryNote(""); }}>
                        <ArrowDownCircle className="w-4 h-4 ml-1" /> إيداع
                      </Button>
                      <Button size="sm" variant="outline" className="flex-1 px-2" onClick={() => { setEntry({ method: m, currency: c, kind: "WITHDRAWAL" }); setEntryAmount(""); setEntryNote(""); }}>
                        <ArrowUpCircle className="w-4 h-4 ml-1" /> سحب
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {boxes.some((b) => b.balance < 0) && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2">
          رصيد أحد الصناديق سالب: أضف إيداعاً بالرصيد الافتتاحي لتصبح الأرقام مطابقة للواقع.
        </p>
      )}

      <div id="box-statement" className="bg-card border border-border rounded-xl overflow-hidden scroll-mt-4">
        <div className="px-5 py-3 border-b border-border flex items-center justify-between flex-wrap gap-2">
          <span className="font-semibold">كشف حساب {boxName(view.method, view.currency)}</span>
          <div className="inline-flex rounded-lg border border-border overflow-hidden text-xs">
            {methods.flatMap((m) => (["USD", "SYP"] as Currency[]).map((c) => (
              <button
                key={m + c}
                type="button"
                onClick={() => setView({ method: m, currency: c })}
                className={cn("px-3 py-1.5", view.method === m && view.currency === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted")}
              >
                {m === "CASH" ? "نقد" : "شام كاش"} {FLAG[c]}
              </button>
            )))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="px-4 py-2 font-medium">التاريخ</th>
                <th className="px-4 py-2 font-medium">البيان</th>
                <th className="px-4 py-2 font-medium">وارد</th>
                <th className="px-4 py-2 font-medium">صادر</th>
                <th className="px-4 py-2 font-medium">الرصيد</th>
                <th className="px-4 py-2 font-medium w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {statement.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">لا توجد حركات.</td></tr>
              ) : (
                pager.pageItems.map((m) => (
                  <tr key={m.ref + m.kind} className="hover:bg-muted/30">
                    <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">{formatDate(m.date)}</td>
                    <td className="px-4 py-2">{m.description}</td>
                    <td className="px-4 py-2 text-green-600 tabular-nums">{m.amount > 0 ? formatMoney(m.amount, view.currency) : ""}</td>
                    <td className="px-4 py-2 text-destructive tabular-nums">{m.amount < 0 ? formatMoney(-m.amount, view.currency) : ""}</td>
                    <td className="px-4 py-2 font-medium tabular-nums">{formatMoney(m.balance, view.currency)}</td>
                    <td className="px-4 py-2">
                      {m.editable && (
                        <Button variant="ghost" size="sm" onClick={() => openMovementEdit(m)} aria-label="تعديل الحركة">
                          <Pencil className="w-4 h-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 pb-3"><TablePagination pager={pager} /></div>
      </div>

      {swaps.length > 0 && (
        <div className="bg-card border border-border rounded-xl p-5">
          <h3 className="font-semibold mb-3">آخر التحويلات بين الصناديق</h3>
          <ul className="text-sm space-y-1 text-muted-foreground">
            {swaps.slice(0, 5).map((s) => (
              <li key={s.id}>
                {formatDate(s.date)}: {formatMoney(s.from_amount, s.from_currency)} ← {formatMoney(s.to_amount, s.to_currency)} (سعر {Number(s.rate).toLocaleString("en-US")})
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Deposit / withdraw */}
      <Dialog open={entry !== null} onOpenChange={(v) => !v && setEntry(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {entry?.kind === "DEPOSIT" ? "إيداع في" : "سحب من"} {entry ? boxName(entry.method, entry.currency) : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>المبلغ ({entry ? FLAG[entry.currency] : ""})</Label>
              <Input type="number" min="0" step="0.01" value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>البيان (مثال: رصيد افتتاحي)</Label>
              <Input value={entryNote} onChange={(e) => setEntryNote(e.target.value)} />
            </div>
            <Button variant="brand" className="w-full" onClick={handleEntry} disabled={addEntry.isPending || !(parseFloat(entryAmount) > 0)}>
              {addEntry.isPending && <Loader2 className="w-4 h-4 animate-spin ml-2" />}
              تأكيد
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editingMovement !== null} onOpenChange={(open) => !open && setEditingMovement(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تعديل حركة الصندوق</DialogTitle>
            <DialogDescription>سيُحدّث هذا التعديل السجل المالي المرتبط بالحركة ورصيد الصندوق.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">{editingMovement?.description}</p>
            <div className="space-y-2">
              <Label>المبلغ ({FLAG[view.currency]})</Label>
              <Input type="number" min="0.01" step="0.01" value={editAmount}
                onChange={(event) => setEditAmount(event.target.value)} />
            </div>
            {view.currency === "SYP" && (
              <div className="space-y-2">
                <Label>سعر الصرف (ل.س لكل 1$)</Label>
                <Input type="number" min="0.0001" step="0.01" value={editRate}
                  onChange={(event) => setEditRate(event.target.value)} />
              </div>
            )}
            <div className="space-y-2">
              <Label>التاريخ</Label>
              <Input type="date" value={editDate} onChange={(event) => setEditDate(event.target.value)} />
            </div>
            {editingMovement && !["sale_payment", "supplier_payment"].includes(editingMovement.kind) && (
              <div className="space-y-2">
                <Label>البيان</Label>
                <Input value={editNote} onChange={(event) => setEditNote(event.target.value)} maxLength={300} />
              </div>
            )}
            <Button variant="brand" className="w-full" onClick={handleMovementEdit}
              disabled={editMovement.isPending || !(Number(editAmount) > 0) || !editDate ||
                (view.currency === "SYP" && !(Number(editRate) > 0))}>
              {editMovement.isPending && <Loader2 className="w-4 h-4 animate-spin ml-2" />}
              حفظ التعديل
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Cash box <-> ShamCash wallet */}
      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تحويل بين النقد وشام كاش</DialogTitle>
            <DialogDescription>لا يُعدّ دخلاً ولا مصروفاً: المال ينتقل من رصيد إلى آخر فقط.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="inline-flex rounded-md border border-border overflow-hidden text-sm">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMoveFrom(m)}
                  className={cn("px-4 py-1.5", moveFrom === m ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}
                >
                  من {METHOD_TITLE[m]} إلى {METHOD_TITLE[m === "CASH" ? "SHAMCASH" : "CASH"]}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-md border border-border overflow-hidden text-sm">
              {(["USD", "SYP"] as Currency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setMoveCurrency(c)}
                  className={cn("px-4 py-1.5", moveCurrency === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}
                >
                  {c === "USD" ? "دولار $" : "ليرة ل.س"}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              الرصيد المتاح في {METHOD_TITLE[moveFrom]}: {formatMoney(balanceOf(moveCurrency, moveFrom), moveCurrency)}
            </p>
            <div className="space-y-2">
              <Label>المبلغ ({FLAG[moveCurrency]})</Label>
              <Input type="number" min="0" step="0.01" value={moveAmount} onChange={(e) => setMoveAmount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>البيان (اختياري)</Label>
              <Input value={moveNote} onChange={(e) => setMoveNote(e.target.value)} maxLength={300} />
            </div>
            <Button
              variant="brand"
              className="w-full"
              onClick={handleMove}
              disabled={walletTransfer.isPending || !(moveAmountNum > 0) || moveAmountNum > balanceOf(moveCurrency, moveFrom)}
            >
              {walletTransfer.isPending && <Loader2 className="w-4 h-4 animate-spin ml-2" />}
              تحويل
            </Button>
            {moveAmountNum > balanceOf(moveCurrency, moveFrom) && (
              <p className="text-xs text-destructive">المبلغ أكبر من الرصيد المتاح.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Exchange popup: amount + typed rate, the switch happens automatically */}
      <Dialog open={swapOpen} onOpenChange={setSwapOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تحويل بين الدولار والليرة ({METHOD_TITLE[swapMethod]})</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="inline-flex rounded-md border border-border overflow-hidden text-sm">
              {(["SYP", "USD"] as Currency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSwapFrom(c)}
                  className={cn("px-4 py-1.5", swapFrom === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground")}
                >
                  من {c === "SYP" ? "الليرة إلى الدولار" : "الدولار إلى الليرة"}
                </button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              الرصيد المتاح: {formatMoney(balanceOf(swapFrom, swapMethod), swapFrom)}
            </p>
            <div className="space-y-2">
              <Label>المبلغ بـ {swapFrom === "SYP" ? "الليرة السورية" : "الدولار"}</Label>
              <Input type="number" min="0" step="0.01" value={swapAmount} onChange={(e) => setSwapAmount(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>سعر الصرف (ليرة لكل 1 دولار)</Label>
              <Input type="number" min="0" step="0.01" placeholder="مثال: 15000" value={swapRate} onChange={(e) => setSwapRate(e.target.value)} />
            </div>
            <div className="bg-muted rounded-lg p-3 text-sm flex justify-between">
              <span>سيُضاف إلى {boxName(swapMethod, swapTo)}:</span>
              <span className="font-bold">{swapResult > 0 ? formatMoney(swapResult, swapTo) : "—"}</span>
            </div>
            <Button
              variant="brand"
              className="w-full"
              onClick={handleSwap}
              disabled={exchange.isPending || swapResult <= 0 || amountNum > balanceOf(swapFrom, swapMethod)}
            >
              {exchange.isPending && <Loader2 className="w-4 h-4 animate-spin ml-2" />}
              تحويل
            </Button>
            {amountNum > balanceOf(swapFrom, swapMethod) && (
              <p className="text-xs text-destructive">المبلغ أكبر من رصيد الصندوق.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
