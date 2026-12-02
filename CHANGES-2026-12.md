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
