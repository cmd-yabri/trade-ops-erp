# Changelog

## 1.1.0 (2026-12-03)

- Reps have an inventory page: «مخزون سيارتي» in the rep's menu lists what is loaded on his car (search, item count, value at selling price).
- Each browser tab keeps its own login: two tabs can be signed in as two users, and refreshing no longer switches a tab to the other account. A new tab starts with the most recent login.
- Sales show their rep: «المندوب» on the sales list, in the sale's details and on the printed invoice.
- Cars show the rep who sells from them; a car's details list his clients and (owner only) this month's sales, collected, open debt, invoices and progress to target.
- Pack (carton) lines are priced per pack: 50 cartons at 8.00 = 400.00, not 399.96 (unit price × pieces). Same rule in sales, offers, purchases, returns, the POS, the car report and the journal. Older saved pack lines may change by a few cents when recalculated.
- A closed fiscal year now also locks cash box entries, transfers and exchanges, account payments and entries (and their deletion), and partner withdrawals dated inside it.

## 1.0.2 (2026-11-14)

- Partners, closing the month: all dates are open now. The close dialog has a start date and an end date with no limits (before, inside or after the period), and the preview updates as you change them. An end date before the start date is still refused. Closing through today or later warns first, because new entries on closed days are blocked.
- Partners: the "before the program" dates (starting balance and previous-profit lines) accept any date, including today.

## 1.0.1 (2026-11-03)

- ShamCash: every payment, expense, income, partner withdrawal, refund, account lump sum and opening-stock payment can now be "cash" or "ShamCash" (a switch row "طريقة الدفع" above the amount, shown while the money boxes module is on). ShamCash has its own USD and SYP balances next to the cash boxes, with its own statement, deposits, withdrawals and USD/SYP exchange. Everything already recorded stays cash.
- Cash boxes: "cash <-> ShamCash" transfer (same currency, not income or expense, editable from the statement). Financials shows a ShamCash badge and how much of the period's income and expenses went through ShamCash; the negative-balance warning names the ShamCash wallet.
- Cash boxes page redesigned: four compact balance cards (cash in green, ShamCash in a second colour), tabs to switch the statement, statement in pages instead of 100 rows.
- Product search: the product field in sales orders, purchase orders and price offers is now a searchable list (type part of the name, Arabic letter variants match, Enter selects) instead of a long drop-down.
- The license / lock screen now shows the Nuqta Web Studio logo and name with WhatsApp numbers and email to contact for an activation key.
- Test fix: the monthly-window finance test no longer depends on the day of the month.

## 1.0.0

First release of TradeOps, a general-purpose (not solar-specific) edition of the SolarOps codebase at SolarOps 1.0.6: blue identity, new ring-and-dot logo, new installer id, new license and recovery keys.
Inventory, purchase and sales orders, offers, returns, payments, cash boxes (USD/SYP), accounts, partners, branches and cars, WhatsApp, backups and licensing carry over unchanged.
