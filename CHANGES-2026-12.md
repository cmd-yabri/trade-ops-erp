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

## Phase 3: accounting, «شجرة حسابات» and fiscal years (2026-12-02), plain TradeOps first
- New optional module «المحاسبة» (`FeatureSettings.accounting`, off by default, admin only) and new Django app `bookkeeping` (migrations bookkeeping 0001, user 0011).
- Design: the journal is DERIVED, not stored. `bookkeeping/engine.py::auto_entries()` turns every finalized sale (revenue, discount, COGS, contractor cost), sales return, customer payment, purchase receipt (landed value by received share), supplier payment, purchase return, wholesale-account payment/entry, opening stock, expense/income (by category), partner withdrawal and USD cash-box deposit/withdrawal/wallet transfer into a balanced USD entry. Editing or deleting a document therefore changes the books at once; no signals, no hooks. Only manual entries and year-closing entries are stored (`JournalEntry`/`JournalLine`).
- Chart: `GLAccount` tree with a default Arabic chart (assets, liabilities, equity, income, expenses with sub-accounts), `system_key` on the accounts the app posts to (they can be renamed/recoded/deactivated but not deleted). Rules: unique code, child type = parent type, parent without lines, no posting to group accounts.
- Reports (all per fiscal year): trial balance (checks debit = credit), income statement, balance sheet (Assets = Liabilities + Equity + current-year profit), ledger per account with running balance, journal with expandable lines. Balance-sheet accounts accumulate over all time, income/expense accounts restart each year.
- Stock reconciliation line: real stock value vs the inventory account; stock corrections/damages change stock without a journal entry, so a difference is shown with the advice to book a manual entry.
- Fiscal years: first year = calendar year of the first activity (dates editable until something is closed, e.g. July-June). Close year: only after it ended and in order; posts a closing entry moving profit/loss to retained earnings (3200), opens the next year. Reopen the latest closed year deletes the closing entry. A closed year is locked: `partners.services.assert_period_open` (already used by expenses, returns, opening payments, cash-box edits) now also refuses dates inside a closed fiscal year, and manual entries too.
- Not posted (warning shown in the journal): SYP-only deposits/withdrawals/transfers (no stored rate) and currency exchanges (they only move money between boxes). Contractor costs accrue to «مستحقات الخدمات والمقاولين» because the app never records paying them; settle with a manual entry.
- UI: page `/accounting` (sidebar «المحاسبة» when the module is on) with tabs: chart tree, journal (+ manual entry dialog with live balance check), ledger, trial balance, statements, fiscal years. Settings -> Optional features has the switch.
- Fixed a first-use race (several requests created the chart/year at once -> 400) with a lock in `_gate`.
- Tests: `bookkeeping/tests.py` (16): trial balance balanced; books equal the app's own reports (profit, receivables, payables, cash, stock); returns; edit/delete propagates; ledger; manual entry rules; account rules; year close/reopen/lock/order/dates; idempotent setup. Full suite 257 OK, tsc clean, eslint 0 errors.
- Verified in Edge: tree, statements (balanced, stock matches), manual entry dialog saved and the trial balance stayed balanced, years tab.
- Not done: per-customer/supplier sub-ledgers in the chart, multi-currency (SYP) journal lines, branch-level books, PDF export of statements.
