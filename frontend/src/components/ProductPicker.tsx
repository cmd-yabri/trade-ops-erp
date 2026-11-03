import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";

export interface ProductOption {
  id: number;
  name: string;
  /** small grey text on the right of the row (stock, price...) */
  hint?: string;
  /** extra words that should also match when searching (category, code) */
  keywords?: string;
}

interface ProductPickerProps {
  value: number | null | undefined;
  onChange: (id: number) => void;
  options: ProductOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    // Arabic: ignore diacritics/tatweel and unify alef / ya / ta-marbuta forms so "اسلاك" finds "أسلاك"
    .replace(/[ً-ٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");

/** Searchable product list: type a few letters of the name instead of scrolling a long drop-down. */
export function ProductPicker({ value, onChange, options, placeholder = "اختر من المخزون", disabled, className }: ProductPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((o) => o.id === value);

  const shown = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return options;
    return options.filter((o) => {
      const haystack = normalize(`${o.name} ${o.keywords ?? ""}`);
      return words.every((w) => haystack.includes(w));
    });
  }, [options, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm",
            "ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          <span className={cn("truncate text-right", !selected && "text-muted-foreground")}>
            {selected ? selected.name : placeholder}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[var(--radix-popover-trigger-width)] min-w-[18rem]" align="start">
        {/* our own filtering (Arabic-aware), so cmdk's is switched off */}
        <Command shouldFilter={false}>
          <CommandInput autoFocus value={query} onValueChange={setQuery} placeholder="ابحث باسم المنتج..." />
          <CommandList className="max-h-64 overflow-y-auto" onWheel={(e) => e.stopPropagation()}>
            <CommandEmpty>لا يوجد منتج بهذا الاسم</CommandEmpty>
            {shown.map((o) => (
              <CommandItem
                key={o.id}
                value={String(o.id)}
                onSelect={() => {
                  onChange(o.id);
                  setOpen(false);
                  setQuery("");
                }}
                className="flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Check className={cn("h-4 w-4 shrink-0", o.id === value ? "opacity-100" : "opacity-0")} />
                  <span className="truncate">{o.name}</span>
                </span>
                {o.hint && <span className="text-xs text-muted-foreground shrink-0">{o.hint}</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
