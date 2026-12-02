import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useSaveAccount } from "@/hooks/useModules";
import { getErrorMessage } from "@/lib/errors";
import type { Account } from "@/types/modules";

interface Props {
  /** "customer" for sales, "supplier" for purchases. */
  kind: "customer" | "supplier";
  /** Called with the new account so the form can select it straight away. */
  onCreated: (account: Account) => void;
  disabled?: boolean;
}

/** "+ new account" button with a small dialog, so a client or supplier can be created without leaving the order form. */
export function QuickAccountDialog({ kind, onCreated, disabled }: Props) {
  const { toast } = useToast();
  const save = useSaveAccount();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const isCustomer = kind === "customer";

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast({ title: "خطأ", description: "الاسم مطلوب.", variant: "destructive" });
      return;
    }
    try {
      const account = await save.mutateAsync({
        data: {
          name: form.name.trim(),
          phone: form.phone.trim(),
          address: form.address.trim(),
          is_customer: isCustomer,
          is_supplier: !isCustomer,
        },
      });
      toast({ title: isCustomer ? "تمت إضافة العميل" : "تمت إضافة المورد" });
      onCreated(account);
      setForm({ name: "", phone: "", address: "" });
      setOpen(false);
    } catch (error) {
      toast({ title: "خطأ", description: getErrorMessage(error, "فشل الحفظ"), variant: "destructive" });
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="gap-1" disabled={disabled} onClick={() => setOpen(true)}>
        <Plus className="w-4 h-4" /> {isCustomer ? "حساب عميل جديد" : "حساب مورد جديد"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{isCustomer ? "حساب عميل جديد" : "حساب مورد جديد"}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleSave();
            }}
          >
            <div className="space-y-2">
              <Label>الاسم</Label>
              <Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>الهاتف</Label>
                <Input dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>العنوان</Label>
                <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
              <Button type="submit" variant="brand" disabled={save.isPending}>حفظ واختيار</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
