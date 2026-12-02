export interface CompanyProfile {
  name: string;
  phone: string;
  phone2: string;
  address: string;
  /** Print options (Settings -> Print options); all optional so old data still type-checks. */
  print_logo?: string;
  print_paper?: "A4" | "A5" | "LETTER" | "RECEIPT";
  print_accent?: string;
  print_font?: "small" | "medium" | "large";
  print_footer?: string;
}

export const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** The business's own name/phones/address for the top of a printed document.
 *  Empty profile -> nothing is printed (never someone else's company). */
export const companyHeaderHtml = (company?: CompanyProfile | null): string => {
  if (!company) return "";
  const lines = [
    company.print_logo && `<img class="store-logo" src="${escapeHtml(company.print_logo)}" alt="" />`,
    company.name && `<div class="store-name">${escapeHtml(company.name)}</div>`,
    company.phone && `<div class="store-phone">${escapeHtml(company.phone)}</div>`,
    company.phone2 && `<div class="store-phone">${escapeHtml(company.phone2)}</div>`,
    company.address && `<div class="store-phone">${escapeHtml(company.address)}</div>`,
  ].filter(Boolean);
  return lines.join("\n              ");
};

/** CSS that applies the owner's print options. Append it AFTER a document's own <style> rules. */
export const printThemeCss = (company?: CompanyProfile | null): string => {
  const paper = company?.print_paper ?? "A4";
  const accent = company?.print_accent;
  const size = { small: "13px", medium: "", large: "18px" }[company?.print_font ?? "medium"];
  const page = {
    A4: "@page { size: A4; margin: 15mm; }",
    A5: "@page { size: A5; margin: 10mm; }",
    LETTER: "@page { size: letter; margin: 15mm; }",
    RECEIPT: "@page { size: 80mm auto; margin: 3mm; }",
  }[paper];
  return `
  ${page}
  .store-logo { display: block; max-height: 72px; max-width: 190px; object-fit: contain; margin: 0 auto 8px; }
  .print-footer { margin-top: 30px; padding-top: 10px; border-top: 1px solid #ddd; text-align: center; color: #555; font-size: .9em; white-space: pre-line; }
  ${size ? `body { font-size: ${size}; }` : ""}
  ${accent ? `.header { border-bottom-color: ${accent} !important; } .store-name, .total-row { color: ${accent} !important; } th { border-bottom-color: ${accent} !important; } .btn-print { background: ${accent} !important; background-color: ${accent} !important; }` : ""}
  ${paper === "RECEIPT" ? `body { padding: 4px !important; font-size: ${size || "12px"}; } .header { flex-direction: column; gap: 8px; margin-bottom: 14px !important; padding-bottom: 10px !important; text-align: center; } .info-section { grid-template-columns: 1fr !important; gap: 4px !important; margin-bottom: 12px !important; } th, td { padding: 4px !important; font-size: .85em; }` : ""}
`;
};

export const printFooterHtml = (company?: CompanyProfile | null): string =>
  company?.print_footer ? `<div class="print-footer">${escapeHtml(company.print_footer)}</div>` : "";

export const printBaseCss = `
  :root { color-scheme: light; }
  html, body { background: #ffffff !important; color: #222222 !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  body { margin: 0; padding: 24px 32px; }
  tr, .totals, .info-section { break-inside: avoid; page-break-inside: avoid; }
  @page { size: A4; margin: 15mm; }
  @media print {
    body { padding: 0; }
    .print-buttons { display: none !important; }
  }
`;

/** Opens printable HTML in the desktop app's print window, or a browser tab when run in a browser. */
export const openPrintWindow = (html: string) => {
  const w = window as unknown as { pywebview?: { api?: { open_print_window?: (h: string) => void } } };
  if (w.pywebview?.api?.open_print_window) {
    w.pywebview.api.open_print_window(html);
    return;
  }
  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
};
