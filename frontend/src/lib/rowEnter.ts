import type { KeyboardEvent } from "react";

/**
 * Enter inside an item row's number box adds the next row (when this row already has a product)
 * and opens its product picker, so a whole invoice can be typed without touching the mouse.
 * Ignores keys typed in portalled pop-ups (the product search box) and in non-input controls.
 */
export function rowEnter(e: KeyboardEvent<HTMLElement>, canAdd: boolean, add: () => void) {
  if (e.key !== "Enter") return;
  const target = e.target as HTMLElement;
  if (target.tagName !== "INPUT" || !e.currentTarget.contains(target)) return;
  e.preventDefault();
  if (!canAdd) return;
  add();
  setTimeout(() => {
    const rows = document.querySelectorAll("[data-item-row]");
    (rows[rows.length - 1]?.querySelector("button[role=combobox]") as HTMLElement | undefined)?.click();
  }, 60);
}
