import { useEffect, useRef, useState } from "react";
import { ImagePlus, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/SimpleSelect";
import { useToast } from "@/hooks/use-toast";
import { useCompany, useUpdateCompany } from "@/hooks/useCompany";
import { getErrorMessage } from "@/lib/errors";
import type { CompanyProfile } from "@/lib/print";

type Opts = Required<Pick<CompanyProfile, "print_logo" | "print_paper" | "print_accent" | "print_font" | "print_footer">>;

const DEFAULTS: Opts = { print_logo: "", print_paper: "A4", print_accent: "", print_font: "medium", print_footer: "" };

/** Shrinks the picked picture to a small PNG so it stays light inside the database and the PDFs. */
function shrinkLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 360 / img.width, 180 / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      let out = canvas.toDataURL("image/png");
      if (out.length > 600_000) out = canvas.toDataURL("image/jpeg", 0.85);
      resolve(out);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("تعذر قراءة الصورة"));
    };
    img.src = url;
  });
}

export function PrintOptionsPanel() {
  const { toast } = useToast();
  const { data: company } = useCompany();
  const update = useUpdateCompany();
  const [opts, setOpts] = useState<Opts>(DEFAULTS);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (company) {
      setOpts({
        print_logo: company.print_logo ?? "",
        print_paper: company.print_paper ?? "A4",
        print_accent: company.print_accent ?? "",
        print_font: company.print_font ?? "medium",
        print_footer: company.print_footer ?? "",
      });
    }
  }, [company]);

  const pickLogo = async (file?: File) => {
    if (!file) return;
    try {
      setOpts({ ...opts, print_logo: await shrinkLogo(file) });
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "تعذر قراءة الصورة"), variant: "destructive" });
    }
  };

  const save = () =>
    update.mutate(opts, {
      onSuccess: () => toast({ title: "تم حفظ خيارات الطباعة" }),
      onError: (error) => toast({ title: "خطأ", description: getErrorMessage(error, "فشل الحفظ"), variant: "destructive" }),
    });

  const accent = opts.print_accent || "#2563eb";
  const previewSize = { small: 12, medium: 14, large: 16 }[opts.print_font];

  return (
    <section className="bg-card border border-border rounded-xl p-6 space-y-4">
      <h2 className="font-semibold flex items-center gap-2">
        <Printer className="w-5 h-5 text-primary" /> خيارات الطباعة وملفات PDF
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>شعار الشركة (يظهر أعلى الفواتير)</Label>
            <div className="flex items-center gap-3">
              <div className="w-28 h-16 border border-dashed border-border rounded-lg flex items-center justify-center bg-muted/40 overflow-hidden">
                {opts.print_logo ? (
                  <img src={opts.print_logo} alt="الشعار" className="max-w-full max-h-full object-contain" />
                ) : (
                  <ImagePlus className="w-6 h-6 text-muted-foreground" />
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  pickLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                {opts.print_logo ? "تغيير" : "رفع شعار"}
              </Button>
              {opts.print_logo && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-destructive"
                  onClick={() => setOpts({ ...opts, print_logo: "" })}
                  title="حذف الشعار"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>مقاس الورق</Label>
              <SimpleSelect
                value={opts.print_paper}
                onChange={(v) => setOpts({ ...opts, print_paper: v as Opts["print_paper"] })}
                options={[
                  { value: "A4", label: "A4" },
                  { value: "A5", label: "A5 (نصف صفحة)" },
                  { value: "LETTER", label: "Letter" },
                  { value: "RECEIPT", label: "إيصال حراري 80 مم" },
                ]}
              />
            </div>
            <div className="space-y-2">
              <Label>حجم الخط</Label>
              <SimpleSelect
                value={opts.print_font}
                onChange={(v) => setOpts({ ...opts, print_font: v as Opts["print_font"] })}
                options={[
                  { value: "small", label: "صغير" },
                  { value: "medium", label: "عادي" },
                  { value: "large", label: "كبير" },
                ]}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>لون الفواتير</Label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={accent}
                aria-label="لون الفواتير"
                onChange={(e) => setOpts({ ...opts, print_accent: e.target.value })}
                className="h-10 w-14 rounded border border-input bg-background cursor-pointer"
              />
              <span className="text-xs text-muted-foreground" dir="ltr">
                {opts.print_accent || "لون كل مستند الافتراضي"}
              </span>
              {opts.print_accent && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setOpts({ ...opts, print_accent: "" })}>
                  الافتراضي
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label>نص أسفل الفاتورة (شكر أو شروط)</Label>
            <Input
              maxLength={300}
              value={opts.print_footer}
              placeholder="شكراً لتعاملكم معنا"
              onChange={(e) => setOpts({ ...opts, print_footer: e.target.value })}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label>معاينة</Label>
          <div className="rounded-lg border border-border bg-white p-4 text-neutral-800" style={{ fontSize: previewSize }}>
            <div className="flex items-start justify-between pb-3" style={{ borderBottom: `2px solid ${accent}` }}>
              <div>
                <div className="font-bold">فاتورة مبيعات</div>
                <div className="text-neutral-500">رقم الطلب: SO-1</div>
              </div>
              <div className="text-center">
                {opts.print_logo && (
                  <img src={opts.print_logo} alt="" className="mx-auto mb-1 max-h-12 max-w-[140px] object-contain" />
                )}
                <div className="font-bold" style={{ color: accent }}>
                  {company?.name || "اسم الشركة"}
                </div>
              </div>
            </div>
            <div className="py-3 text-neutral-500">المنتجات والكميات تظهر هنا…</div>
            <div className="font-bold" style={{ color: accent }}>
              الكلي: $100.00
            </div>
            {opts.print_footer && (
              <div className="mt-3 pt-2 border-t text-center text-neutral-600">{opts.print_footer}</div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            تنطبق الخيارات على فواتير المبيعات والمشتريات وعروض الأسعار. الإيصال الحراري مناسب للطابعات الصغيرة.
          </p>
        </div>
      </div>
      <Button variant="brand" onClick={save} disabled={update.isPending}>
        حفظ خيارات الطباعة
      </Button>
    </section>
  );
}
