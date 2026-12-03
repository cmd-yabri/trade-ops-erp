import { useMemo, useRef, useState } from "react";
import { Loader2, Minus, Plus, Printer, Receipt, Search, ShoppingBasket, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QuantityInput } from "@/components/QuantityInput";
import { SimpleSelect } from "@/components/SimpleSelect";
import { PackUnitSelect } from "@/components/PackUnitSelect";
import { QuickAccountDialog } from "@/components/QuickAccountDialog";
import { useToast } from "@/hooks/use-toast";
import { useCompany } from "@/hooks/useCompany";
import { useCategories, useProducts } from "@/hooks/useInventory";
import { useAccounts } from "@/hooks/useModules";
import { useAddSalesPayment, useCreateSalesOrder, useDeleteSalesOrder, useFinalizeOrder } from "@/hooks/useSales";
import { useFeatures } from "@/contexts/FeaturesContext";
import { ThermalPrinterDialog, receiptCompany, useThermalPrint } from "@/components/ThermalPrinter";
import { loadPrinterSettings, type ReceiptData } from "@/lib/thermal";
import { getErrorMessage } from "@/lib/errors";
import {
  companyHeaderHtml,
  escapeHtml,
  openPrintWindow,
  printBaseCss,
  printFooterHtml,
  printThemeCss,
} from "@/lib/print";
import { factorOf, formatPacks, lineAmount, lineQty, linePrice, packQty, round, shownPrice, typePackPrice } from "@/lib/packs";
import { cn, formatDate, formatMoney, round2 } from "@/lib/utils";
import type { Product } from "@/types/api";

interface CartLine {
  product: Product;
  quantity: number; // base units
  unit_price: string; // per base unit
  pack_name?: string;
  pack_factor?: number | string;
  pack_price?: string;
}

type PayMode = "full" | "part" | "credit";

const lineTotal = (l: CartLine) => lineAmount(l.quantity, l.unit_price, l.pack_factor);

export default function POS() {
  const { toast } = useToast();
  const { data: products = [], isLoading } = useProducts();
  const { data: categories = [] } = useCategories();
  const { data: company } = useCompany();
  const { features, branchId } = useFeatures();
  const { data: accounts = [] } = useAccounts(features.accounts);
  const createOrder = useCreateSalesOrder();
  const finalize = useFinalizeOrder();
  const addPayment = useAddSalesPayment();
  const deleteOrder = useDeleteSalesOrder();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [account, setAccount] = useState("");
  const [customer, setCustomer] = useState("");
  const [discount, setDiscount] = useState("");
  const [mode, setMode] = useState<PayMode>("full");
  const [partAmount, setPartAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastOrder, setLastOrder] = useState<{ id: number; html: string; receipt: ReceiptData } | null>(null);
  const thermal = useThermalPrint();
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedAccount = accounts.find((a) => String(a.id) === account);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        (category === "all" || String(p.category_details?.id ?? p.category ?? "") === category) &&
        (!q || p.name.toLowerCase().includes(q)),
    );
  }, [products, search, category]);

  const priceFor = (p: Product) =>
    (selectedAccount && p.wholesale_price) || p.selling_price || p.unit_cost || "0";

  const add = (p: Product) => {
    setCart((cur) => {
      const i = cur.findIndex((l) => l.product.id === p.id && !l.pack_name);
      if (i >= 0) return cur.map((l, j) => (j === i ? { ...l, quantity: round(l.quantity + 1, 3) } : l));
      return [...cur, { product: p, quantity: 1, unit_price: String(priceFor(p)) }];
    });
  };

  const patch = (i: number, next: Partial<CartLine>) =>
    setCart((cur) => cur.map((l, j) => (j === i ? { ...l, ...next } : l)));

  const subtotal = round2(cart.reduce((s, l) => s + lineTotal(l), 0));
  const disc = Math.min(Math.max(parseFloat(discount) || 0, 0), subtotal);
  const total = round2(subtotal - disc);
  const paying = mode === "full" ? total : mode === "credit" ? 0 : Math.min(Math.max(parseFloat(partAmount) || 0, 0), total);

  const receiptData = (id: number, lines: CartLine[], grand: number, paid: number, discountValue: number): ReceiptData => ({
    title: "إيصال بيع",
    number: `SO-${id}`,
    date: formatDate(new Date()),
    company: receiptCompany(company),
    customer: selectedAccount?.name || customer.trim() || "زبون نقدي",
    lines: lines.map((l) => ({
      name: l.product.name,
      qty: lineQty({ ...l, quantity: l.quantity }),
      price: formatMoney(linePrice(l, l.unit_price)),
      total: formatMoney(lineTotal(l)),
    })),
    totals: [
      ...(discountValue > 0 ? [{ label: "خصم", value: formatMoney(discountValue) }] : []),
      { label: "الإجمالي", value: formatMoney(grand), bold: true },
      { label: "المدفوع", value: formatMoney(paid) },
      ...(grand - paid > 0.005 ? [{ label: "المتبقي", value: formatMoney(round2(grand - paid)), bold: true }] : []),
    ],
    footer: company?.print_footer,
  });

  const receiptHtml = (id: number, lines: CartLine[], grand: number, paid: number, discountValue: number) => {
    const rows = lines
      .map(
        (l) => `<tr><td>${escapeHtml(l.product.name)}</td><td>${escapeHtml(lineQty({ ...l, quantity: l.quantity }))}</td>
          <td>${formatMoney(linePrice(l, l.unit_price))}</td><td>${formatMoney(lineTotal(l))}</td></tr>`,
      )
      .join("");
    return `<html dir="rtl"><head><meta charset="UTF-8"><title>SO-${id}</title><style>
      ${printBaseCss}
      body { font-family: 'Arial', 'Tahoma', sans-serif; }
      .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; border-bottom: 2px solid #2563eb; padding-bottom: 12px; }
      .store-name { font-size: 1.4em; font-weight: bold; color: #2563eb; }
      .store-phone { color: #666; margin-top: 4px; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; }
      th { background: #f8f9fa; padding: 8px; text-align: right; border-bottom: 2px solid #dee2e6; }
      td { padding: 6px 8px; border-bottom: 1px solid #eee; text-align: right; }
      .totals { margin-top: 16px; } .total-row { font-size: 1.2em; font-weight: bold; color: #2563eb; }
      .print-buttons { text-align: center; margin-top: 24px; } button { padding: 8px 18px; border: 0; border-radius: 4px; cursor: pointer; font-size: 15px; }
      .btn-print { background: #2563eb; color: #fff; }
      ${printThemeCss(company)}
    </style></head><body>
      <div class="header"><div><h2 style="margin:0">إيصال بيع</h2><p>SO-${id} · ${formatDate(new Date())}</p></div>
        <div class="store-info" style="text-align:center">${companyHeaderHtml(company)}</div></div>
      <p><strong>العميل:</strong> ${escapeHtml(selectedAccount?.name || customer.trim() || "زبون نقدي")}</p>
      <table><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">
        ${discountValue > 0 ? `<p>خصم: ${formatMoney(discountValue)}</p>` : ""}
        <p class="total-row">الإجمالي: ${formatMoney(grand)}</p>
        <p>المدفوع: ${formatMoney(paid)}</p>
        ${grand - paid > 0.005 ? `<p>المتبقي: ${formatMoney(round2(grand - paid))}</p>` : ""}
      </div>
      ${printFooterHtml(company)}
      <div class="print-buttons"><button class="btn-print" onclick="window.print()">طباعة</button></div>
      <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 400); });</script>
    </body></html>`;
  };

  const checkout = async () => {
    if (cart.length === 0 || busy) return;
    if (mode === "credit" && !account && !customer.trim()) {
      toast({ title: "خطأ", description: "البيع الآجل يحتاج اسم عميل أو حساب.", variant: "destructive" });
      return;
    }
    setBusy(true);
    let orderId: number | null = null;
    let booked = false; // the sale is final once stock was deducted
    try {
      const order = await createOrder.mutateAsync({
        client_name: selectedAccount?.name || customer.trim() || "زبون نقدي",
        client_phone: selectedAccount?.phone || "",
        account: account ? Number(account) : null,
        branch: branchId ?? undefined,
        discount: String(disc || 0),
        items: cart.map((l) => ({
          product: l.product.id,
          quantity: l.quantity,
          unit_price: l.unit_price,
          pack_name: l.pack_name || "",
          pack_factor: l.pack_name ? l.pack_factor : 1,
        })),
      });
      orderId = order.id;
      await finalize.mutateAsync(order.id);
      booked = true;
      if (paying > 0) await addPayment.mutateAsync({ orderId: order.id, payment: { amount: String(paying) } });
      const html = receiptHtml(order.id, cart, total, paying, disc);
      const receipt = receiptData(order.id, cart, total, paying, disc);
      setLastOrder({ id: order.id, html, receipt });
      toast({ title: `تم البيع SO-${order.id}`, description: `الإجمالي ${formatMoney(total)}` });
      setCart([]);
      setDiscount("");
      setPartAmount("");
      setMode("full");
      setCustomer("");
      setAccount("");
      // with a roll printer set to auto, the receipt goes straight to it instead of the paper-size print window
      if (loadPrinterSettings().auto && (await thermal.print(receipt))) {
        /* printed */
      } else {
        openPrintWindow(html);
      }
      searchRef.current?.focus();
    } catch (error) {
      // a sale that could not be finalized (not enough stock...) must not stay behind as a draft
      if (orderId !== null && !booked) {
        try {
          await deleteOrder.mutateAsync({ id: orderId });
        } catch {
          /* it stays in "مبيعات" as an unfinished order; the user sees it there */
        }
      }
      if (booked) {
        // stock and the sale are booked; only the payment failed, so keep the cart empty and say so clearly
        setCart([]);
        toast({
          title: `تم البيع SO-${orderId} لكن لم تُسجَّل الدفعة`,
          description: `سجّلها من صفحة المبيعات. ${getErrorMessage(error, "")}`,
          variant: "destructive",
        });
      } else {
        toast({ title: "تعذر إتمام البيع", description: getErrorMessage(error, "فشل البيع"), variant: "destructive" });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold text-foreground flex items-center gap-2">
          <ShoppingBasket className="w-7 h-7 text-primary" /> نقطة البيع
        </h1>
        <p className="text-muted-foreground mt-1">بيع سريع: اختر المنتجات، ثم أتمم البيع واطبع الإيصال.</p>
      </div>
      <div className="flex justify-end -mt-2">
        <ThermalPrinterDialog />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4 items-start">
        {/* products */}
        <section className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute right-3 top-3 w-4 h-4 text-muted-foreground" />
              <Input
                ref={searchRef}
                autoFocus
                className="pr-9"
                placeholder="ابحث عن منتج… (Enter يضيف النتيجة الوحيدة)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && shown.length === 1) {
                    add(shown[0]);
                    setSearch("");
                  }
                }}
              />
            </div>
            <SimpleSelect
              className="w-44"
              value={category}
              onChange={setCategory}
              options={[{ value: "all", label: "كل الفئات" }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          </div>
          {isLoading ? (
            <div className="py-16 text-center text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin mx-auto" />
            </div>
          ) : shown.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground rounded-xl border border-dashed">لا توجد منتجات مطابقة.</div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
              {shown.map((p) => {
                const stock = Number(p.current_stock ?? 0);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => add(p)}
                    className={cn(
                      "text-right rounded-xl border bg-card p-3 hover:border-primary hover:shadow-md transition-all",
                      "focus:outline-none focus:ring-2 focus:ring-ring",
                      stock <= 0 && "opacity-50",
                    )}
                  >
                    <div className="font-semibold leading-snug line-clamp-2 min-h-[2.5rem]">{p.name}</div>
                    <div className="mt-2 flex items-end justify-between">
                      <span className="text-primary font-bold">{formatMoney(priceFor(p))}</span>
                      <span className={cn("text-xs", stock <= Number(p.reorder_threshold ?? 0) ? "text-amber-600" : "text-muted-foreground")}>
                        {formatPacks(stock, p.packs, p.unit)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* cart */}
        <section className="rounded-xl border bg-card p-4 space-y-3 lg:sticky lg:top-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">السلة ({cart.length})</h2>
            {cart.length > 0 && (
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setCart([])}>
                إفراغ
              </Button>
            )}
          </div>

          <div className="max-h-[42vh] overflow-y-auto space-y-2 pr-1">
            {cart.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">السلة فارغة. اضغط على منتج لإضافته.</p>
            ) : (
              cart.map((l, i) => (
                <div key={i} className="rounded-lg bg-muted/60 p-2 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-sm leading-snug">{l.product.name}</span>
                    <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0"
                      onClick={() => setCart((cur) => cur.filter((_, j) => j !== i))}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <div className="flex items-end gap-2 flex-wrap">
                    <PackUnitSelect
                      product={l.product}
                      item={l}
                      priceKey="unit_price"
                      onItem={(next) => patch(i, next)}
                    />
                    <div className="flex items-center gap-1">
                      <Button type="button" variant="outline" size="icon" className="h-9 w-9"
                        onClick={() => patch(i, { quantity: Math.max(round(l.quantity - factorOf(l), 3), 0) })}>
                        <Minus className="w-3 h-3" />
                      </Button>
                      <div className="w-16">
                        <QuantityInput
                          allowDecimal={!!l.product.allow_decimal}
                          value={packQty(l)}
                          onChange={(n) => patch(i, { quantity: round(n * factorOf(l), 3) })}
                        />
                      </div>
                      <Button type="button" variant="outline" size="icon" className="h-9 w-9"
                        onClick={() => patch(i, { quantity: round(l.quantity + factorOf(l), 3) })}>
                        <Plus className="w-3 h-3" />
                      </Button>
                    </div>
                    <div className="w-20">
                      <Input
                        type="number"
                        step="0.01"
                        aria-label="السعر"
                        value={shownPrice(l as never, "unit_price")}
                        onChange={(e) => patch(i, typePackPrice(l, e.target.value, "unit_price"))}
                      />
                    </div>
                    <span className="mr-auto font-semibold text-sm">{formatMoney(lineTotal(l))}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 border-t pt-3">
            {features.accounts ? (
              <div className="space-y-1">
                <Label className="text-xs">العميل</Label>
                <SimpleSelect
                  value={account || "none"}
                  onChange={(v) => setAccount(v === "none" ? "" : v)}
                  options={[
                    { value: "none", label: "زبون نقدي" },
                    ...accounts.filter((a) => a.is_customer && a.is_active).map((a) => ({ value: String(a.id), label: a.name })),
                  ]}
                />
                <QuickAccountDialog kind="customer" onCreated={(acc) => setAccount(String(acc.id))} />
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs">اسم العميل (اختياري)</Label>
                <Input value={customer} placeholder="زبون نقدي" onChange={(e) => setCustomer(e.target.value)} />
              </div>
            )}
            <div className="flex items-center gap-2">
              <Label className="text-xs w-12">خصم</Label>
              <Input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {([["full", "نقداً كاملاً"], ["part", "دفعة"], ["credit", "آجل"]] as const).map(([k, label]) => (
                <Button key={k} type="button" size="sm" variant={mode === k ? "brand" : "outline"} onClick={() => setMode(k)}>
                  {label}
                </Button>
              ))}
            </div>
            {mode === "part" && (
              <Input type="number" min="0" step="0.01" placeholder="المبلغ المدفوع الآن" value={partAmount}
                onChange={(e) => setPartAmount(e.target.value)} />
            )}
          </div>

          <div className="rounded-lg bg-primary/5 p-3 space-y-1">
            {disc > 0 && (
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>المجموع</span>
                <span>{formatMoney(subtotal)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-bold">
              <span>الإجمالي</span>
              <span className="text-primary">{formatMoney(total)}</span>
            </div>
            {mode !== "full" && (
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>يبقى دَيناً</span>
                <span>{formatMoney(round2(total - paying))}</span>
              </div>
            )}
          </div>

          <Button variant="brand" className="w-full h-12 text-base" disabled={cart.length === 0 || busy} onClick={checkout}>
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : "إتمام البيع وطباعة الإيصال"}
          </Button>
          {lastOrder && (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" size="sm" className="gap-2" onClick={() => openPrintWindow(lastOrder.html)}>
                <Printer className="w-4 h-4" /> طباعة عادية
              </Button>
              <Button variant="ghost" size="sm" className="gap-2" disabled={thermal.busy} onClick={() => thermal.print(lastOrder.receipt)}>
                <Receipt className="w-4 h-4" /> طابعة الرول (SO-{lastOrder.id})
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
