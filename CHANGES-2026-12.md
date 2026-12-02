# Change log, December 2026 work (see PLAN.md)

Format: date, phase, what changed, files, tests.

## Phase 0: fix and verify (2026-12-02)
- Baseline: TradeOps 229 tests OK, Plus 243 tests OK, `tsc` clean, eslint 0 errors (12 fast-refresh warnings in shadcn ui files, left as is).
- Phone app verified end to end against the fake Supabase in iPhone emulation: pairing link, PIN (123456 is refused as too easy, by design), unlock, "synced" chip, stock tab with the 3 demo products. Screenshots on the Desktop: `phone-1-pair.png`, `phone-2-home.png`, `phone-3-stock.png`.
- Desktop audit of 12 pages (1366x768): no console errors, no horizontal overflow. Found and fixed:
  - Dashboard "اتجاهات الأرباح" and Financials charts were blank frames with no data -> empty-state message (`ProfitTrendsChart.tsx`, `Financials.tsx`).
  - Settings change-password fields were not inside a `<form>` (browser warning) -> real form, Enter submits (`Settings.tsx`).
  - Plus Settings showed "TradeOps v2.0.0" -> "TradeOps Plus v2.0.0".
- Plus README: installer path `%LOCALAPPDATA%\Programs\TradeOps Plus`, registry `HKCU\Software\TradeOpsPlus`.
- Also committed pending small fixes: tailwind config ESM import, main.py log line uses APP_TITLE.

## Phase 1: quick wins (2026-12-02), plain TradeOps first
- Renames: sidebar and page titles «أوامر البيع» -> «مبيعات», «أوامر الشراء» -> «مشتريات»; create buttons on both pages are now just «إنشاء» (sales dialog title «إنشاء عملية بيع»). Purchases header lost a stray `pt-6` so both pages line up. Descriptive texts (Offers, Financials, Features) follow the new names.
  - Note: the exact text «إضافة مشروع» does not exist in the UI; the closest was the purchases button «إضافة أمر شراء», now «إنشاء». Confirm with Feras if he meant something else.
- Quick account: new `components/QuickAccountDialog.tsx`. In the sales form «حساب عميل جديد» and in the purchase form «حساب مورد جديد» create a wholesale account in a small dialog and select it immediately (needs the "Wholesale accounts" module, as before).
- Item rows: sales and offers forms open with one empty row (purchases already did). Enter in a row's quantity/price box adds the next row and opens its product picker (`lib/rowEnter.ts`); ignored for the search box and for rows without a product.
- Print options: `CompanyProfile` got `print_logo` (data URI, PNG/JPEG/WebP, <= 700k chars, shrunk in the browser to 360x180), `print_paper` (A4, A5, LETTER, RECEIPT 80 mm), `print_accent` (#rrggbb), `print_font` (small/medium/large), `print_footer`. Migration `user/0010_print_options`. Validation in `CompanyProfileSerializer`. New Settings panel `PrintOptionsPanel` (admin only) with live preview. `lib/print.ts` gained `printThemeCss` and `printFooterHtml`; logo goes into `companyHeaderHtml`; sales, purchase and offer PDFs all use them.
- Settings company save now sends only the 4 company fields (no stale print options).
- Tests: `tradeops/test_print_options.py` (4 tests). Full suite 233 OK, tsc clean, eslint 0 errors.
- Verified in Edge against a throwaway data dir: one row at open, quick-add client selects it, Enter adds a row and opens the picker, logo upload + colour + footer saved and shown in the preview.
- Not done yet in Phase 1: user guide text for the renames, receipts printed on a real 80 mm printer.

## Phase 2: units (packs) and POS (2026-12-02), plain TradeOps first
- Units: stock stays in the product's own unit (`Product.unit`, e.g. قطعة). New model `inventory.ProductUnit` (name, factor = base units per pack, optional pack price) = the packs «علبة صغيرة x5, علبة x50, كرتونة x250». Max 6 per product, names unique, factor > 1, whole numbers unless the product allows fractions. Product API reads/writes `packs` (replace-all semantics, `inventory/packs.py`).
- Lines of sales orders, purchase orders and offers keep quantity + unit price per BASE unit (so stock, costs, returns, reports, phone sync are untouched) plus a snapshot `pack_name` / `pack_factor` that must match one of the product's packs (`validate_pack`). Offer -> sale copies the snapshot. Migrations: inventory 0007, order 0012, offers 0003, purchase_order 0013.
- Money: sales/offer `unit_price` now has 4 decimals (was 2) so a pack price divides exactly enough; line `total_price` of sales and offers is rounded to cents per line (purchases already did). All 233 older tests still pass.
- UI: chain editor in the product dialog (`PackEditor`: "علبة تحتوي 10 علب صغيرة"), unit chooser in the item rows of sales, purchases, offers (`PackUnitSelect`; quantity and price are typed per chosen unit, e.g. 2 كرتونة at $55), pack-aware stock hints (`2 كرتونة + 1 علبة + 4 قطعة`), pack-aware invoice, purchase and offer printouts, inventory table shows the breakdown.
- POS: new page `/pos` «نقطة البيع» (sidebar item + button on the dashboard). Product grid with search (Enter adds the single match) and category filter, cart with unit chooser, +/- buttons, price edit, discount, customer (account select + quick-add, or free name), payment: full cash / partial / credit. Checkout = create + finalize + payment, then prints a receipt (uses the company logo, colour, paper and footer). A sale that cannot be finalized (not enough stock) deletes its draft and shows the reason; if only the payment fails the sale stays booked and the toast says so.
- Tests: `tradeops/test_packs.py` (8). Suite 241 OK, tsc clean, eslint 0 errors.
- Verified in Edge on a throwaway data dir: product with chain 5/10/5 shows "= 250 قطعة", sale of 2 cartons stored as 500 pieces at 0.2200 = $110, POS sale with a box = $21.50 with receipt, failed POS sale (250 > stock) left no draft.
- Not done: barcode scanning (products have no barcode field yet), POS on the phone app, carton prices per customer type.
