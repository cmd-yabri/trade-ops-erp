# Handoff: TradeOps, TradeOps Plus, Akeel Icecream Factory (December 2026)

Written 2026-12-03. Everything below is committed locally (nothing pushed anywhere; none of the three repos has a remote).
Read this first, then `CHANGES-2026-12.md` (detailed change log per phase) and `PLAN.md` (checklist) in the same folder.

## 1. The three products

| Product | Folder | What it is | Phone sync | Tests | Latest commit |
|---|---|---|---|---|---|
| **TradeOps** | `Desktop\TradeOps` | Offline Windows exe (Django + React) for trade shops | none | 275 | `1abfbd9` |
| **TradeOps Plus** | `Desktop\TradeOps-Plus` | Same + Nuqta Sync (phone apps through Supabase) | sales app + owner app | 296 | `973f9ee` |
| **Akeel Icecream Factory** | `Desktop\Akeel-Icecream-Factory` | Fork of Plus: teal/cream theme, fridges + crystal glasses loans page | sales app + owner app | 317 | `ff6fe18` |

Owner/user: Feras. Arabic RTL UI everywhere. Working order used: plain TradeOps first, then port to Plus, then Akeel.
Commit style: no Co-Authored-By trailer (the user asked for this earlier).

## 2. Stack and conventions

- Django 5 + DRF, SQLite, waitress; React 18 / Vite / TypeScript / Tailwind / shadcn; react-query; recharts.
- Packaging: PyInstaller + pywebview + Inno Setup (`build_exe.bat`, `installer\*.iss`). **No installer has been rebuilt or install-tested for Plus 2.1 or Akeel 1.0.0.**
- Plus / Akeel: Nuqta Sync = Supabase as an encrypted edit log, laptop is the authority, phones are PWAs. AES-256-GCM, keys never go to Supabase.
- Windows gotchas: repo files are CRLF (git warns on every commit, harmless); write scripts to files instead of big bash heredocs with Arabic; never `robocopy /XD` by folder name on venv/node_modules; run Python with `-X utf8` when printing Arabic; run `.venv\Scripts\python.exe manage.py ...` (not `-I`).
- Helper scripts live in `C:\Users\msi\AppData\Local\Temp` (temporary, can vanish): `sub.py` (CRLF-safe text replace), `start_dev.sh`, `multi.py`, `ak_sync.py`, `plus_admin.py`, pairing link files.

## 3. What was built (all three unless noted)

### Phase 0/1: fixes and quick wins
- Chart empty states, Settings password form fix, Plus label/README fixes.
- «أوامر البيع» renamed «مبيعات», «أوامر الشراء» «مشتريات»; create buttons say «إنشاء». (The text «إضافة مشروع» never existed in the UI: unconfirmed which button Feras meant.)
- Add a client/supplier account from inside the sales/purchase/offer forms (`QuickAccountDialog`).
- One item row ready; Enter adds the next row (`lib/rowEnter.ts`).
- Print options: logo, paper (A4/A5/Letter/80 mm receipt), accent colour, font size, footer (`PrintOptionsPanel`, `lib/print.ts`, CompanyProfile fields, migration user 0010).

### Phase 2: units and POS
- Multi-level packs per product (carton > box > small box > piece): stock stays in base units; lines keep a pack snapshot (`inventory/packs.py`, `lib/packs.ts`, `PackEditor`).
- POS page `/pos` (+ dashboard button), checkout = create + finalize + payment, receipt print.

### Phase 3: accounting
- `backend/bookkeeping/`: chart of accounts (default Arabic chart), derived double-entry journal (auto entries are computed from documents, never stored; only manual + closing entries are stored), ledger, trial balance, income statement, balance sheet.
- Fiscal years: close (profit to retained earnings), reopen, closed years lock editing. UI: `pages/Accounting.tsx`. Feature flag `FeatureSettings.accounting`.

### Phase 4: sales reps (مندوبين)
- Role `REP`; deny-by-default API allowlist (`reps/permissions.py`); a rep sees only his sales, clients, car and the car's stock; owner follow-up page `pages/Reps.tsx`; rep home `pages/RepHome.tsx`.
- Reps use the Cars module (agreed with Feras).

### Phase 5: Plus port and Akeel fork
- Akeel: own name, AppId, data folder `%LOCALAPPDATA%\AkeelIcecream`, own licence/recovery keys in `C:\Users\msi\AkeelIcecream-vendor\` (backup `D:\AkeelIcecream-vendor-backup\`), teal `174 78% 28%` on cream, cone logo.
- Akeel only: `backend/loans/` + `pages/Equipment.tsx` («الثلاجات والجامات»): lending fridges/crystal glasses is **not a sale** (no revenue, stock or cash). Types, loans, partial returns (OK/damaged/lost), overdue flags, per-customer summary, printed receipt slip. Loans are editable (customer, phone, quantity, serial, dates, deposit, note) since 2026-12-03; number fields fixed ("05" bug).

### Roll-paper receipt printing for reps (all three)
- `frontend/src/lib/thermal.ts` draws the receipt on a canvas (Arabic RTL, logo, header, lines, totals, footer) and sends ESC/POS raster (`GS v 0`). 58 mm (384 dots) or 80 mm (576 dots).
- Three transports: **BLE** (Web Bluetooth; Chrome/Edge; https or localhost only), **RawBT** Android app (classic-Bluetooth printers; works from http), **COM port** (Web Serial; desktop).
- `components/ThermalPrinter.tsx` (button + dialog, settings per device in localStorage `tradeops.thermal`). POS auto-prints after a sale; receipt button on sales list/dialog; printer button on rep home.
- Verified with a fake BLE printer only. **Not tested on a real printer.** Most cheap portable printers are classic Bluetooth, so RawBT is the realistic path.

### Phone apps (Plus and Akeel)
- **Sales phone app** (`frontend/mobile`, build `npm run build:mobile` -> `dist-mobile`): new sale, my sales, stock. Not rep-aware (no car/clients), no loans page, no receipt printing yet.
- **Owner phone app** (`frontend/admin`, build `npm run build:admin` -> `dist-admin`, separate address, separate icon/manifest): Home (today/month sales, collected, profit, debts, low stock, reps), Approvals (approve/reject waiting phone sales), Sales (with profit), Debts (tap to call), More: Reps, Stock (with costs), Akeel also Loans (fridges/glasses), Settings (lock, unpair).
- Security: owner feeds are sealed with a second key `SyncSettings.admin_key` that only admin-paired devices receive (`Device.role = admin`; needs an admin-role user). Sales phones can download but not open them (tested).
- Approvals: phone sends action `kind="decide"`; accepted only from a non-revoked admin device; laptop settles the target with the normal rules and reports the real outcome (e.g. not enough stock).
- Pairing UI: «ربط هاتف» asks sales app vs owner app. New setting «رابط تطبيق المدير» (`SyncSettings.admin_app_url`).
- Backend: `backend/sync/` (`admin_feeds.py`, `engine.py`, `settle.py`, `views.py`, `models.py`; migrations sync 0002 admin role+key, 0003 admin_app_url).

## 4. How to run everything locally (dev)

Use `start_dev.sh <repo> <port> <data-folder-name>`; it sets `TRADEOPS_SYNC_WORKER=1`, `TRADEOPS_DEBUG=1`, `TRADEOPS_LICENSE_BYPASS=1`, `TRADEOPS_NO_SIDECAR=1`, `TRADEOPS_DATA_DIR=C:/Users/msi/AppData/Local/Temp/<name>/data`.

| What | Address | Data folder | How |
|---|---|---|---|
| TradeOps | http://127.0.0.1:8000 | `Temp\to-dev\data` | runserver 8000 |
| Plus | http://127.0.0.1:8010 | `Temp\plus-preview\data` | `start_dev.sh TradeOps-Plus 8010 plus-preview` |
| Akeel | http://127.0.0.1:8020 | `Temp\ak-dev\data` | `start_dev.sh Akeel-Icecream-Factory 8020 ak-dev` |
| Plus fake Supabase | http://127.0.0.1:54321 | in memory | `.venv\Scripts\python tools\fake_supabase.py` |
| Akeel fake Supabase | http://127.0.0.1:54322 | in memory | `python tools\fake_supabase.py 54322` |
| Plus sales phone app | http://127.0.0.1:8081 | static `dist-mobile` | `python -m http.server 8081 --bind 0.0.0.0` in `frontend\dist-mobile` |
| Akeel sales phone app | http://127.0.0.1:8082 | static | same, port 8082 |
| Plus owner app | http://127.0.0.1:8083 | static `dist-admin` | same, port 8083 |
| Akeel owner app | http://127.0.0.1:8084 | static | same, port 8084 |

Dev logins (dev data only, not real): owner `owner` / `Owner-Pass1`; Plus salesperson `sami` / `Sami-Pass1`, `layla` / `Layla-Pass-12345`; Akeel `omar` / `Omar-Pass-12345`; TradeOps demo reps `Rep-Pass-12345`.

To serve the built UI from Django the frontend must be built and collected: `cd frontend; npm run build`, then `cd backend; manage.py collectstatic --noinput --clear` (otherwise a **white screen**: scripts 404 from the stale `staticfiles` folder). Run `manage.py migrate` on any old dev database (Plus preview needed it).

Tests: `cd backend; ..\.venv\Scripts\python.exe manage.py test` (about a minute). Frontend: `cd frontend; npx tsc -p tsconfig.app.json --noEmit; npx eslint src` (0 errors, 15 warnings baseline).

### Pairing a phone in dev
1. Plus/Akeel desktop: Devices page, set Supabase URL (`http://127.0.0.1:54321`, dev only), keys (`sb_publishable_dev` / `sb_secret_dev`), app URLs (sales: 8081/8082, owner: 8083/8084), enable sync.
2. «ربط هاتف», choose sales app or owner app, user, name -> link/QR. Open the link; choose a 6-digit PIN (not 123456 or all-same digits).
3. **One vault per browser address**: a second pairing in the same browser at the same address replaces the first. For several test devices use separate browser profiles / InPrivate, or alternate `127.0.0.1` and `localhost`.
4. A fresh fake Supabase is empty: if the laptop thinks it already published a feed, change a product price to force a republish.

## 5. Decisions made with Feras
- Chart of accounts: full double-entry. Fiscal year closing in one database.
- Reps: desktop login + phone app. Lending fridges/glasses is not a sale.
- Akeel = copy of Plus, teal + cream.
- Owner app: separate app (not the same app with different screens); "everything basically" (dashboard, sales, debts, stock, reps, approvals, loans).
- Don't add Co-Authored-By trailers to commits.

## 6. Known gaps and open items
- [ ] Installers (TradeOps 1.0.x, Plus 2.1, Akeel 1.0.0) not rebuilt/install-tested; user guides not regenerated (renames, new features).
- [ ] Real Supabase + real phones never tested; phone apps are not hosted (they need https: crypto needs a secure context, so `http://192.168...` does not work). Hosting plan: Netlify/Cloudflare Pages, one site per app (sales, owner).
- [ ] Sales phone app: not rep-aware (car/clients), no loans page, no receipt printing, no unit packs.
- [ ] Owner app: read-only except approve/reject; no payments collection, no product editing; reject path only covered by automated tests, not clicked in a browser; no push notifications; laptop must be on for fresh data.
- [ ] Real roll printer untested (BLE/RawBT/COM). RawBT intent URL untested on a phone.
- [ ] Accounting: SYP journal lines, per-customer sub-ledgers, PDF export of statements missing. No barcode scanning in POS.
- [ ] Owner and sales apps share one Supabase project and device table; admin feeds are sealed with the admin key but visible as ciphertext to every paired device.
- [ ] Which button was «إضافة مشروع»? Unresolved.
- [ ] Akeel names/keys: backup of vendor keys exists on D:; real licence flow untested.
- Stray `TradeOps-Plus\data` and similar folders are git-ignored dev databases from mistaken runs; safe to delete.

## 7. Reference
- Detailed change log: `CHANGES-2026-12.md` in each repo; plan/checklist: `PLAN.md`.
- Vault copies: `D:\second-brain\01-programming\tradeops-roadmap-2026-12.md`, `tradeops-changes-2026-12.md`, and this handoff `tradeops-handoff-2026-12.md`.
- Memory note: `C:\Users\msi\.claude\projects\C--Users-msi\memory\dec_2026_tradeops_phases.md`.
- Screenshots on the Desktop: `phone-*.png` (Plus sales app), `akeel-phone-*.png`, `akeel-admin-*.png`, `admin-phone-*.png` (owner apps).
- Full conversation transcript: `C:\Users\msi\.claude\projects\C--Users-msi\23bdcdf3-8d3b-4416-aad9-236931b481f1.jsonl`.
