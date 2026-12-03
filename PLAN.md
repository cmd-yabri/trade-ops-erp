# TradeOps / TradeOps Plus / Akeel Icecream Factory: plan and checklist

Status 2026-12-02: **phases 0 to 5 built, tested and committed.** Details of every change: `CHANGES-2026-12.md` (same folder).
Order used: plain TradeOps -> ported to TradeOps Plus -> copied to `Desktop\Akeel-Icecream-Factory`.

## Decisions (Feras, 2026-12-02)
- Chart of accounts: full double-entry. Reps: desktop login + phone app. Phone app preview: local first.
- Akeel: copy of TradeOps Plus, teal + cream. Lending fridges/glasses is NOT a sale. Year close in one database. Reps use the Cars module.

## Phase 0: fix and verify - DONE
- [x] Tests, tsc, eslint clean in TradeOps and Plus (then every phase re-checked)
- [x] Desktop audit of all pages in a browser; fixed blank charts (empty states), Settings password form, Plus label, Plus README
- [x] Phone app shown: local fake Supabase, iPhone emulation, screenshots `Desktop\phone-1-pair.png` .. `phone-3-stock.png`
- [ ] Phone app on a real phone / real Supabase / hosted PWA (needs Feras's accounts)

## Phase 1: quick wins - DONE (TradeOps + Plus + Akeel)
- [x] «أوامر البيع» -> «مبيعات», «أوامر الشراء» -> «مشتريات»; create buttons «إنشاء» (the text «إضافة مشروع» does not exist in the UI: confirm which button was meant)
- [x] Add client / supplier account from inside the sales and purchase forms
- [x] One item row ready in sales, purchases and offers; Enter adds the next row and opens its product picker
- [x] PDF options: logo, paper (A4/A5/Letter/80 mm receipt), colour, font size, footer text
- [x] UI audit fixes. [ ] user guide text for the renames

## Phase 2: units and POS - DONE
- [x] Multi-level packs per product (carton > box > small box > piece), stock stays in the base unit, lines remember the pack
- [x] POS page `/pos` + button on the dashboard, receipt print. [ ] barcode scanning (no barcode field yet)

## Phase 3: accounting - DONE
- [x] Chart of accounts (default Arabic chart, editable tree), derived double-entry journal, manual entries, ledger, trial balance, income statement, balance sheet, stock reconciliation
- [x] Fiscal years: close (profit to retained earnings, next year opens), reopen, lock of closed years, first-year dates editable
- [ ] SYP journal lines (no stored rate), per-customer sub-ledgers, PDF export of statements

## Phase 4: sales reps - DONE (desktop)
- [x] Role REP: sees only own sales (debt and paid), own clients, own car and its stock; deny-by-default API
- [x] Owner follow-up page: sales, collection, debt, profit, target progress, daily chart, clients, car stock, invoices
- [x] Roll-paper (58/80 mm) receipt printing for reps: Bluetooth BLE / RawBT / COM; auto-print after POS sale. [ ] test on a real printer
- [ ] Phone app rep-aware (feeds per rep car/clients, settle onto his car)

## Phase 5: port and fork - DONE
- [x] Ported to TradeOps Plus (289 tests)
- [x] Akeel Icecream Factory: own name, AppId, data folder, keys (+ backup on D:), teal/cream theme, cone logo, fridges + glasses loans page (305 tests)
- [ ] Installers for Plus 2.1 / Akeel 1.0.0 not built or install-tested; user guides not regenerated

## Test counts
TradeOps 275, TradeOps Plus 289, Akeel 305 (all OK), tsc clean, eslint 0 errors.
