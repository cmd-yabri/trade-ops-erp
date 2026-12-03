import { useState } from "react";
import { Bluetooth, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SimpleSelect } from "@/components/SimpleSelect";
import { useToast } from "@/hooks/use-toast";
import { useCompany } from "@/hooks/useCompany";
import { getErrorMessage } from "@/lib/errors";
import type { CompanyProfile } from "@/lib/print";
import {
  loadPrinterSettings,
  pair,
  printReceipt,
  savePrinterSettings,
  support,
  testReceipt,
  type PaperWidth,
  type PrinterMethod,
  type PrinterSettings,
  type ReceiptData,
} from "@/lib/thermal";

export const receiptCompany = (c?: CompanyProfile | null): ReceiptData["company"] =>
  c ? { name: c.name, phone: c.phone, phone2: c.phone2, address: c.address, logo: c.print_logo } : undefined;

/** `print(receipt)` prints on the saved roll printer and reports problems in Arabic. */
export function useThermalPrint() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const print = async (data: ReceiptData) => {
    setBusy(true);
    try {
      await printReceipt(data);
      return true;
    } catch (error) {
      // the browser's "no device chosen" is a cancel, not a failure
      if (error instanceof DOMException && error.name === "NotFoundError") return false;
      toast({ title: "تعذرت الطباعة على الطابعة الحرارية", description: getErrorMessage(error, "تحقق من تشغيل الطابعة وربطها"), variant: "destructive" });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { print, busy };
}

const METHODS: { value: PrinterMethod; label: string; hint: string }[] = [
  { value: "ble", label: "بلوتوث مباشر من المتصفح (BLE)", hint: "Chrome على أندرويد أو Edge على الحاسوب، ويلزم https أو localhost." },
  { value: "rawbt", label: "تطبيق RawBT على أندرويد", hint: "الأضمن لمعظم الطابعات الصغيرة؛ يعمل على أي رابط. ثبّت RawBT واربط الطابعة من إعدادات البلوتوث." },
  { value: "serial", label: "منفذ COM (بلوتوث/USB) على الحاسوب", hint: "طابعة مربوطة في ويندوز وتظهر كمنفذ COM." },
];

/** Printer button + settings dialog. Settings live on this device only (every rep's phone has its own printer). */
export function ThermalPrinterDialog({ compact }: { compact?: boolean }) {
  const { toast } = useToast();
  const { data: company } = useCompany();
  const { print, busy } = useThermalPrint();
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<PrinterSettings>(loadPrinterSettings);
  const [pairing, setPairing] = useState(false);

  const update = (next: Partial<PrinterSettings>) => {
    const merged = { ...s, ...next };
    setS(merged);
    savePrinterSettings(merged);
  };

  const available = support[s.method]();
  const method = METHODS.find((m) => m.value === s.method)!;

  const doPair = async () => {
    setPairing(true);
    try {
      update({ deviceName: await pair(s) });
      toast({ title: "تم ربط الطابعة" });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) {
        toast({ title: "تعذر ربط الطابعة", description: getErrorMessage(error, "تأكد أن الطابعة تعمل وأنها غير مربوطة بجهاز آخر"), variant: "destructive" });
      }
    } finally {
      setPairing(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size={compact ? "icon" : "sm"} className="gap-2" onClick={() => setOpen(true)} title="إعدادات الطابعة الحرارية">
        <Bluetooth className="w-4 h-4" />
        {!compact && "الطابعة الحرارية"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>طابعة الإيصالات المحمولة</DialogTitle>
            <DialogDescription>للطابعات الحرارية الصغيرة (رولّ). الإعدادات تُحفظ على هذا الجهاز فقط.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>طريقة الاتصال</Label>
              <SimpleSelect value={s.method} onChange={(v) => update({ method: v as PrinterMethod })} options={METHODS.map((m) => ({ value: m.value, label: m.label }))} />
              <p className="text-xs text-muted-foreground">{method.hint}</p>
              {!available && (
                <p className="text-xs text-amber-600">
                  {s.method === "rawbt" ? "هذه الطريقة خاصة بأجهزة أندرويد." : "هذا المتصفح أو هذا العنوان لا يدعم الطريقة. جرّب تطبيق RawBT أو متصفحاً آخر."}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label>عرض ورق الرول</Label>
              <SimpleSelect
                value={String(s.paper)}
                onChange={(v) => update({ paper: Number(v) as PaperWidth })}
                options={[
                  { value: "58", label: "58 مم (الأكثر شيوعاً في الطابعات المحمولة)" },
                  { value: "80", label: "80 مم" },
                ]}
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <Label htmlFor="thermal-auto" className="cursor-pointer">
                اطبع الإيصال تلقائياً بعد كل عملية بيع
              </Label>
              <Switch id="thermal-auto" checked={s.auto} onCheckedChange={(v) => update({ auto: v })} />
            </div>
            {s.method !== "rawbt" && (
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" className="gap-2" onClick={doPair} disabled={pairing || !available}>
                  {pairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bluetooth className="w-4 h-4" />} ربط الطابعة
                </Button>
                <span className="text-sm text-muted-foreground">{s.deviceName ? `المربوطة: ${s.deviceName}` : "لا توجد طابعة مربوطة"}</span>
              </div>
            )}
            <Button type="button" variant="brand" className="w-full gap-2" disabled={busy || !available} onClick={() => print(testReceipt(receiptCompany(company)))}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} طباعة إيصال تجريبي
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
