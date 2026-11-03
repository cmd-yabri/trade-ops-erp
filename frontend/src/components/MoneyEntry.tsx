import { useState } from "react";
import { Banknote, Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn, round2 } from "@/lib/utils";
import { useFeatures } from "@/contexts/FeaturesContext";
import { Currency, MoneyInput, PayMethod } from "@/types/modules";

export interface MoneyState {
  currency: Currency;
  /** cash box or ShamCash wallet */
  method: PayMethod;
  /** typed in `currency` */
  amount: string;
  /** SYP per 1 USD (only used for SYP) */
  rate: string;
}

const RATE_KEY = "last_syp_rate";

export const lastRate = (): string => {
  try {
    return localStorage.getItem(RATE_KEY) || "";
  } catch {
    return "";
  }
};
const rememberRate = (rate: string) => {
  try {
    if (rate) localStorage.setItem(RATE_KEY, rate);
  } catch {
    /* ignore */
  }
};

export const emptyMoney = (): MoneyState => ({ currency: "USD", method: "CASH", amount: "", rate: lastRate() });

/** USD value of what was typed (0 when incomplete). */
export const usdValue = (m: MoneyState): number => {
  const amount = parseFloat(m.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  if (m.currency === "USD") return round2(amount);
  const rate = parseFloat(m.rate);
  return Number.isFinite(rate) && rate > 0 ? round2(amount / rate) : 0;
};

/** Fields the API expects for a payment / expense / withdrawal. */
export const toMoneyPayload = (m: MoneyState): MoneyInput => {
  if (m.currency === "SYP") {
    rememberRate(m.rate);
    return { currency: "SYP", method: m.method, paid_amount: m.amount, exchange_rate: m.rate };
  }
  return { currency: "USD", method: m.method, amount: round2(parseFloat(m.amount)).toFixed(2) };
};

interface MoneyEntryProps {
  value: MoneyState;
  onChange: (value: MoneyState) => void;
  /** show the USD / SYP switch (Money boxes feature) */
  enabled: boolean;
  label?: string;
  className?: string;
}

/** Amount field with an optional USD / SYP switch and exchange rate (SYP per 1 USD). */
export function MoneyEntry({ value, onChange, enabled, label = "المبلغ", className }: MoneyEntryProps) {
  const [touchedRate, setTouchedRate] = useState(false);
  const usd = usdValue(value);
  const { features } = useFeatures();
  const showMethod = enabled && features.shamcash;

  return (
    <div className={cn("space-y-2", className)}>
      {showMethod && (
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">طريقة الدفع</Label>
          <div className="grid grid-cols-2 rounded-lg border border-border overflow-hidden text-sm" role="group" aria-label="طريقة الدفع">
            {(["CASH", "SHAMCASH"] as PayMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChange({ ...value, method: m })}
                className={cn(
                  "flex items-center justify-center gap-2 py-2 font-medium transition-colors",
                  value.method === m ? (m === "CASH" ? "bg-emerald-600 text-white" : "bg-violet-600 text-white") : "bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                {m === "CASH" ? <Banknote className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                {m === "CASH" ? "نقداً" : "شام كاش"}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Label>{label}</Label>
        {enabled && (
          <div className="grid grid-cols-2 w-full rounded-lg border border-border overflow-hidden text-sm" role="group" aria-label="العملة">
            {(["USD", "SYP"] as Currency[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onChange({ ...value, currency: c })}
                className={cn(
                  "py-2 font-medium transition-colors",
                  value.currency === c ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                {c === "USD" ? "دولار $" : "ليرة ل.س"}
              </button>
            ))}
          </div>
        )}
      </div>
      <Input
        type="number"
        min="0"
        step="0.01"
        placeholder={value.currency === "USD" ? "0.00" : "المبلغ بالليرة"}
        value={value.amount}
        onChange={(e) => onChange({ ...value, amount: e.target.value })}
      />
      {enabled && value.currency === "SYP" && (
        <div className="grid grid-cols-2 gap-3 items-end">
          <div className="space-y-1">
            <Label className="text-xs">سعر الصرف (ل.س لكل 1$)</Label>
            <Input
              type="number"
              min="0"
              step="0.01"
              placeholder="مثال: 15000"
              value={value.rate}
              onChange={(e) => {
                setTouchedRate(true);
                onChange({ ...value, rate: e.target.value });
              }}
            />
          </div>
          <p className={cn("text-sm pb-2", usd > 0 ? "text-foreground" : "text-muted-foreground")}>
            {usd > 0 ? `= ${usd.toLocaleString("en-US", { style: "currency", currency: "USD" })}` : touchedRate ? "أدخل المبلغ والسعر" : ""}
          </p>
        </div>
      )}
    </div>
  );
}
