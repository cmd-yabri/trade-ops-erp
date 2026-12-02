# TradeOps / TradeOps Plus / Akeel Icecream Factory: plan and checklist (2026-12-02)

Status: **DRAFT, waiting for Feras's approval. No code changed yet.**
Order of work: build in plain TradeOps -> port by hand to TradeOps Plus -> copy Plus to `Desktop\Akeel-Icecream-Factory`.

## Decisions (Feras, 2026-12-02)
- Chart of accounts: **full double-entry** (automatic journal entries from sales, purchases, payments, expenses; ledger per account; trial balance).
- Sales reps (المندوبين): **desktop restricted login + phone app** (Plus sync).
- Phone app: **local preview now** (fake Supabase, phone-size window + reachable from the real phone on the same Wi-Fi). Real Supabase/Netlify later.
- Akeel Icecream Factory: **copy of TradeOps Plus, teal + cream palette**, fridges/crystal-glass loans page.

## Phase 0: Fix and verify
- [ ] Run full tests, eslint, `tsc` in TradeOps and Plus; fix every failure
- [ ] Click through every page in a real browser, list UI/UX errors (RTL, spacing, dialogs, empty states, print), fix them
- [ ] Fix Plus README (installer path `%LOCALAPPDATA%\Programs\TradeOpsPlus`, registry `Software\TradeOpsPlus`)
- [ ] Show the phone app: run fake Supabase + Plus + `build:mobile`, screenshot in phone size, expose on LAN for the real phone (HTTPS limit: PWA install needs HTTPS, so LAN preview is for viewing only)

## Phase 1: Quick wins (both products)
- [ ] Rename «أوامر البيع» -> «مبيعات», «إضافة مشروع» -> «إنشاء» (everywhere: menus, titles, buttons, PDFs, user guide)
- [ ] Same naming system for the purchases section
- [ ] Add client / supplier from inside the sales and purchase forms (inline dialog, auto-selects the new account)
- [ ] Product form: first item row already present; Enter adds a new row; + button stays
- [ ] More PDF options: logo upload, paper size, colours, visible fields, footer text, applied to all printed documents
- [ ] Full UI/UX audit pass, fixes

## Phase 2: Units and POS
- [ ] Multi-level units per product (carton > box > small box > piece, ratio per level); stock stored in the base unit; sales and purchases pick any unit; migration keeps existing data
- [ ] POS page + button on the home page (search/barcode, cart, payment, receipt print)

## Phase 3: Accounting
- [ ] Chart of accounts «شجرة حسابات» (tree, codes, types: asset/liability/equity/income/expense, default Arabic chart)
- [ ] Journal engine: auto entries from sales, purchases, payments, expenses, partner withdrawals, cash-box moves; manual entries; reversal instead of delete
- [ ] Ledger per account, trial balance, link to existing financial reports
- [ ] Financial year: close year (lock periods, post closing entries, carry balances forward), open new year, old years stay viewable, undo only before the next year has entries

## Phase 4: Sales reps (مندوبين)
- [ ] Role `rep`: sees only own sales (paid + debt), own clients, own car and its inventory; no costs/profit
- [ ] Admin sees everything
- [ ] Admin follow-up page per rep: sales, collections, outstanding debt, car stock, targets, daily/monthly progress
- [ ] Phone app (Plus): rep-scoped feeds (own clients, own car stock, own sales/debts)

## Phase 5: Port and fork
- [ ] Port every change to TradeOps Plus by hand; bump versions; run all tests including sync
- [ ] Copy Plus to `Desktop\Akeel-Icecream-Factory`: new name/AppId/data folder/registry/mutex, new licence + recovery keys (+ backup on D:), teal + cream colours, new logo
- [ ] Fridges + crystal glasses (جامات بلور) page: items loaned per customer, quantity, date, deposit, return status, per-customer balance, print receipt
- [ ] Phone view for reps shows fridge loans of their clients
- [ ] Build installers, smoke-test, update memory.md and the vault

## Docs
- [ ] This file + `CHECKLIST` ticks kept current in each project; vault note `D:\second-brain\01-programming\tradeops-roadmap-2026-12.md`; update `memory.md` after each phase

## Assumptions to confirm
- Fridge/glass loans are tracked as items out per customer (not as sales); deposit optional.
- Year close keeps one database and tags entries by fiscal year.
- Reps use existing Cars module for their car.
