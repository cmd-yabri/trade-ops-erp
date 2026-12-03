"""Double-entry books derived from the documents: balanced, equal to the app's own reports, closable by year."""
from datetime import date, timedelta
from decimal import Decimal

from rest_framework.test import APIClient

from invoice import services as invoice_services
from tradeops.tests import Base, D

TODAY = date.today()


class BooksBase(Base):
    def setUp(self):
        super().setUp()
        self.client.put("/api/system/features/", {"accounting": True, "money_boxes": True, "accounts": True}, format="json")

    def tb(self, **params):
        res = self.client.get("/api/bookkeeping/trial-balance/", params)
        self.assertEqual(res.status_code, 200, res.content)
        return res.data

    def by_code(self, rows):
        return {r["code"]: r for r in rows}

    def scenario(self):
        """Buy 10 panels (supplier invoice 700, paid 300), sell 4 with a discount and a service, customer pays 200,
        rent 50, other income 20, a return of one panel."""
        panel = self.product("Panel", cost="0", price="0", stock=0)
        po = self.client.post("/api/purchases/po/", {"supplier": "S", "items": [
            {"product": panel.id, "quantity": 10, "unit_cost": "70"}]}, format="json")
        self.assertEqual(po.status_code, 201, po.content)
        self.assertEqual(self.client.post(f"/api/purchases/po/{po.data['id']}/receive/").status_code, 200)
        self.assertEqual(self.client.post(f"/api/purchases/po/{po.data['id']}/add-payment/", {"amount": "300"}, format="json").status_code, 201)
        res = self.client.post("/api/orders/sales/", {"client_name": "Ali", "discount": "20", "items": [
            {"product": panel.id, "quantity": 4, "unit_price": "100"}],
            "freelance_jobs": [{"job_type": "install", "contractor_name": "Sam", "cost_to_company": "30", "charge_to_client": "60"}]},
            format="json")
        self.assertEqual(res.status_code, 201, res.content)
        order = res.data["id"]
        self.assertEqual(self.client.post(f"/api/orders/sales/{order}/finalize/").status_code, 200)
        self.assertEqual(self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "200"}, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/invoice/expenses/", {"type": "EXPENSE", "description": "إيجار", "category": "RENT", "amount": "50"}, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/invoice/expenses/", {"type": "INCOME", "description": "عمولة", "category": "OTHER_INCOME", "amount": "20"}, format="json").status_code, 201)
        return panel, order


class BooksTests(BooksBase):
    def test_default_chart_is_created_and_feature_is_required(self):
        self.client.put("/api/system/features/", {"accounting": False}, format="json")
        self.assertEqual(self.client.get("/api/bookkeeping/accounts/").status_code, 403)
        self.client.put("/api/system/features/", {"accounting": True}, format="json")
        rows = self.client.get("/api/bookkeeping/accounts/").data
        codes = {r["code"] for r in rows}
        self.assertTrue({"1110", "1200", "1300", "2100", "3200", "4100", "5100", "5310"} <= codes)
        self.assertTrue(all(r["balance"] == 0 for r in rows))

    def test_staff_cannot_open_the_books(self):
        staff = self.login(self.staff, APIClient())
        self.assertEqual(staff.get("/api/bookkeeping/accounts/").status_code, 403)

    def test_trial_balance_is_balanced_and_matches_the_app_reports(self):
        self.scenario()
        data = self.tb()
        self.assertTrue(data["balanced"], data)
        self.assertGreater(D(data["debit_total"]), 0)
        rows = self.by_code(data["rows"])
        # cash: +200 sale payment -300 supplier -50 rent +20 income
        self.assertEqual(D(rows["1110"]["debit"]) - D(rows["1110"]["credit"]), D("-130"))
        # receivable = what the app says customers still owe
        opened = invoice_services.open_balances()
        self.assertEqual(D(rows["1200"]["debit"]), D(opened["receivables"]))
        self.assertEqual(D(rows["2100"]["credit"]), D(opened["payables"]))  # 700 - 300
        # profit of the books = profit of the financial report
        st = self.client.get("/api/bookkeeping/statements/").data
        report = invoice_services.totals()
        self.assertEqual(D(st["income_statement"]["net_profit"]), D(report["net_profit"]))
        self.assertTrue(st["balance_sheet"]["balanced"])
        self.assertEqual(D(st["stock_check"]["difference"]), D("0"))

    def test_returns_keep_the_books_equal_to_the_reports(self):
        panel, order = self.scenario()
        item = self.client.get(f"/api/orders/sales/{order}/").data["items"][0]
        res = self.client.post(f"/api/orders/sales/{order}/returns/", {"lines": [{"item": item["id"], "quantity": 1}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        data = self.tb()
        self.assertTrue(data["balanced"])
        st = self.client.get("/api/bookkeeping/statements/").data
        self.assertEqual(D(st["income_statement"]["net_profit"]), D(invoice_services.totals()["net_profit"]))
        self.assertEqual(D(st["stock_check"]["difference"]), D("0"))

    def test_editing_a_document_changes_the_books_at_once(self):
        panel, order = self.scenario()
        before = D(self.client.get("/api/bookkeeping/statements/").data["income_statement"]["net_profit"])
        exp = self.client.get("/api/invoice/expenses/").data
        exp = exp["results"] if isinstance(exp, dict) else exp
        rent = next(e for e in exp if e["category"] == "RENT")
        self.assertEqual(self.client.delete(f"/api/invoice/expenses/{rent['id']}/").status_code, 204)
        after = D(self.client.get("/api/bookkeeping/statements/").data["income_statement"]["net_profit"])
        self.assertEqual(after - before, D("50"))

    def test_ledger_of_an_account_runs_a_balance(self):
        self.scenario()
        cash = next(a for a in self.client.get("/api/bookkeeping/accounts/").data if a["code"] == "1110")
        led = self.client.get(f"/api/bookkeeping/accounts/{cash['id']}/ledger/").data
        self.assertEqual(D(led["closing"]), D("-130"))
        self.assertEqual(D(led["rows"][-1]["balance"]), D(led["closing"]))
        self.assertEqual(len(led["rows"]), 4)


class ManualEntryTests(BooksBase):
    def accounts(self):
        return {a["code"]: a for a in self.client.get("/api/bookkeeping/accounts/").data}

    def post(self, lines, day=None, memo="قيد"):
        return self.client.post("/api/bookkeeping/journal/", {"date": str(day or TODAY), "memo": memo, "lines": lines}, format="json")

    def test_balanced_entry_is_saved_and_shows_in_the_books(self):
        a = self.accounts()
        res = self.post([{"account": a["1110"]["id"], "debit": "100"}, {"account": a["3100"]["id"], "credit": "100"}], memo="رأس مال")
        self.assertEqual(res.status_code, 201, res.content)
        data = self.tb()
        rows = self.by_code(data["rows"])
        self.assertEqual(D(rows["1110"]["debit"]), D("100"))
        self.assertEqual(D(rows["3100"]["credit"]), D("100"))
        self.assertTrue(data["balanced"])
        journal = self.client.get("/api/bookkeeping/journal/").data["entries"]
        self.assertEqual([e["memo"] for e in journal], ["رأس مال"])
        self.assertIsNotNone(journal[0]["manual_id"])

    def test_bad_entries_are_refused(self):
        a = self.accounts()
        cash, cap, group = a["1110"]["id"], a["3100"]["id"], a["1100"]["id"]
        for lines in (
            [{"account": cash, "debit": "100"}, {"account": cap, "credit": "90"}],           # not balanced
            [{"account": cash, "debit": "100"}],                                              # one line
            [{"account": cash, "debit": "100", "credit": "100"}, {"account": cap, "credit": "0"}],  # both sides
            [{"account": group, "debit": "100"}, {"account": cap, "credit": "100"}],         # group account
            [{"account": cash, "debit": "0"}, {"account": cap, "credit": "0"}],              # empty lines
        ):
            self.assertEqual(self.post(lines).status_code, 400, lines)

    def test_manual_entry_can_be_deleted_until_its_year_is_closed(self):
        a = self.accounts()
        e = self.post([{"account": a["1110"]["id"], "debit": "5"}, {"account": a["3100"]["id"], "credit": "5"}]).data
        self.assertEqual(self.client.delete(f"/api/bookkeeping/entries/{e['id']}/").status_code, 204)

    def test_account_crud_rules(self):
        a = self.accounts()
        res = self.client.post("/api/bookkeeping/accounts/", {"code": "5391", "name": "ضيافة", "type": "EXPENSE", "parent": a["5300"]["id"]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        new = res.data["id"]
        self.assertEqual(self.client.post("/api/bookkeeping/accounts/", {"code": "5391", "name": "x", "type": "EXPENSE"}, format="json").status_code, 400)  # duplicate code
        self.assertEqual(self.client.post("/api/bookkeeping/accounts/", {"code": "9", "name": "x", "type": "ASSET", "parent": a["5300"]["id"]}, format="json").status_code, 400)  # type mismatch
        self.assertEqual(self.client.delete(f"/api/bookkeeping/accounts/{a['1110']['id']}/").status_code, 409)  # system account
        self.assertEqual(self.client.delete(f"/api/bookkeeping/accounts/{a['5300']['id']}/").status_code, 409)  # has children
        self.assertEqual(self.client.delete(f"/api/bookkeeping/accounts/{new}/").status_code, 204)
        renamed = self.client.put(f"/api/bookkeeping/accounts/{a['1110']['id']}/", {"name": "الخزنة"}, format="json")
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(self.tb()["balanced"], True)  # posting still finds the renamed system account


class FiscalYearTests(BooksBase):
    def years(self):
        return self.client.get("/api/bookkeeping/years/").data["years"]

    def test_a_year_exists_and_can_be_closed_after_it_ends(self):
        years = self.years()
        self.assertEqual(len(years), 1)
        current = years[0]
        res = self.client.post(f"/api/bookkeeping/years/{current['id']}/close/")
        self.assertEqual(res.status_code, 400)  # still running

    def _backdated_year(self):
        """A completed year (last year) with one sale and one expense in it."""
        last_year = TODAY.year - 1
        day = date(last_year, 6, 15)
        panel = self.product("Panel", cost="50", price="100", stock=10)
        order = self.order(panel, qty=2, price="100")
        self.assertEqual(self.client.post(f"/api/orders/sales/{order}/finalize/").status_code, 200)
        from order.models import SalesOrder
        from datetime import datetime
        SalesOrder.objects.filter(pk=order).update(finalized_at=datetime(last_year, 6, 15, 10, 0))
        self.assertEqual(self.client.post("/api/invoice/expenses/", {"type": "EXPENSE", "description": "إيجار", "category": "RENT", "amount": "40", "date": str(day)}, format="json").status_code, 201)
        return last_year

    def test_close_year_moves_profit_to_retained_earnings_and_locks_the_year(self):
        last_year = self._backdated_year()
        years = self.years()
        first = years[0]
        self.assertEqual(str(first["start"]), f"{last_year}-01-01")
        res = self.client.post(f"/api/bookkeeping/years/{first['id']}/close/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(D(res.data["profit"]), D("60"))  # 200 revenue - 100 cogs - 40 rent
        years = self.years()
        self.assertTrue(years[0]["is_closed"])
        self.assertFalse(years[1]["is_closed"])
        # the closed year still shows its profit...
        old = self.client.get("/api/bookkeeping/statements/", {"year": years[0]["id"]}).data
        self.assertEqual(D(old["income_statement"]["net_profit"]), D("60"))
        self.assertTrue(old["balance_sheet"]["balanced"])
        # ...and the new year starts from zero with the profit in retained earnings
        new = self.client.get("/api/bookkeeping/statements/", {"year": years[1]["id"]}).data
        self.assertEqual(D(new["income_statement"]["net_profit"]), D("0"))
        self.assertTrue(new["balance_sheet"]["balanced"])
        retained = next(r for r in new["balance_sheet"]["equity"] if r["code"] == "3200")
        self.assertEqual(D(retained["amount"]), D("60"))
        tb = self.tb(year=years[1]["id"])
        self.assertTrue(tb["balanced"])
        # nothing can be booked inside the closed year any more
        a = {x["code"]: x for x in self.client.get("/api/bookkeeping/accounts/").data}
        res = self.client.post("/api/bookkeeping/journal/", {"date": f"{last_year}-07-01", "memo": "x", "lines": [
            {"account": a["1110"]["id"], "debit": "1"}, {"account": a["3100"]["id"], "credit": "1"}]}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.client.post("/api/invoice/expenses/", {"type": "EXPENSE", "description": "x", "category": "RENT", "amount": "1", "date": f"{last_year}-07-01"}, format="json")
        self.assertEqual(res.status_code, 400, res.content)

    def test_reopen_restores_the_year(self):
        self._backdated_year()
        first = self.years()[0]
        self.client.post(f"/api/bookkeeping/years/{first['id']}/close/")
        res = self.client.post(f"/api/bookkeeping/years/{first['id']}/reopen/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(self.years()[0]["is_closed"])
        st = self.client.get("/api/bookkeeping/statements/", {"year": first["id"]}).data
        self.assertEqual(D(st["income_statement"]["net_profit"]), D("60"))
        retained = [r for r in st["balance_sheet"]["equity"] if r["code"] == "3200"]
        self.assertEqual(retained, [])  # no closing entry any more

    def test_cannot_close_a_year_before_an_older_open_one(self):
        self._backdated_year()
        years = self.years()
        self.assertGreaterEqual(len(years), 2)
        res = self.client.post(f"/api/bookkeeping/years/{years[1]['id']}/close/")
        self.assertEqual(res.status_code, 400)

    def test_first_year_dates_can_be_changed_until_something_is_closed(self):
        first = self.years()[0]
        start = date(TODAY.year - 1, 7, 1)
        end = date(TODAY.year, 6, 30)
        res = self.client.put(f"/api/bookkeeping/years/{first['id']}/", {"start": str(start), "end": str(end)}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(str(self.years()[0]["start"]), str(start))
        self.assertEqual(self.client.put(f"/api/bookkeeping/years/{first['id']}/", {"start": str(end), "end": str(start)}, format="json").status_code, 400)


class SetupIdempotencyTests(BooksBase):
    def test_repeated_setup_keeps_one_chart_and_one_year(self):
        from .chart import ensure_default_chart
        from .engine import ensure_fiscal_year
        from .models import FiscalYear, GLAccount

        for _ in range(3):
            ensure_default_chart()
            ensure_fiscal_year()
        self.assertEqual(FiscalYear.objects.filter(start__year=TODAY.year).count(), 1)
        self.assertEqual(GLAccount.objects.filter(code="1110").count(), 1)
        total = GLAccount.objects.count()
        GLAccount.objects.filter(system_key="cogs").delete()  # a missing system account comes back
        ensure_default_chart()
        self.assertEqual(GLAccount.objects.count(), total)


class ClosedYearMoneyTests(BooksBase):
    """Every money write dated inside a closed fiscal year is refused, not only sales and expenses."""

    def setUp(self):
        super().setUp()
        self.client.put("/api/system/features/", {"partners": True}, format="json")
        self.day = str(date(TODAY.year - 1, 5, 5))
        first = self.client.get("/api/bookkeeping/years/").data["years"][0]
        self.client.put(f"/api/bookkeeping/years/{first['id']}/", {"start": f"{TODAY.year - 1}-01-01", "end": f"{TODAY.year - 1}-12-31"}, format="json")
        self.client.post("/api/cashbox/entries/", {"currency": "USD", "kind": "DEPOSIT", "amount": "500", "date": self.day}, format="json")
        from accounts.models import Account
        self.shop = Account.objects.create(name="محل", is_customer=True)
        res = self.client.post(f"/api/accounts/{self.shop.id}/payments/", {"direction": "IN", "amount": "5", "currency": "USD", "date": self.day}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.client.post(f"/api/accounts/{self.shop.id}/entries/", {"kind": "DEBIT", "amount": "7", "date": self.day}, format="json")
        res = self.client.post(f"/api/bookkeeping/years/{first['id']}/close/")
        self.assertEqual(res.status_code, 200, res.content)

    def test_cash_box_writes_into_a_closed_year_are_refused(self):
        for path, body in (("/api/cashbox/entries/", {"currency": "USD", "kind": "WITHDRAWAL", "amount": "1", "date": self.day}),
                           ("/api/cashbox/exchanges/", {"from_currency": "USD", "from_amount": "1", "rate": "13000", "date": self.day}),
                           (f"/api/accounts/{self.shop.id}/payments/", {"direction": "IN", "amount": "1", "currency": "USD", "date": self.day}),
                           (f"/api/accounts/{self.shop.id}/entries/", {"kind": "DEBIT", "amount": "1", "date": self.day})):
            self.assertEqual(self.client.post(path, body, format="json").status_code, 400, path)
        self.assertEqual(self.client.post("/api/cashbox/entries/", {"currency": "USD", "kind": "WITHDRAWAL", "amount": "1"}, format="json").status_code, 201)

    def test_deleting_closed_year_account_lines_is_refused(self):
        from accounts.models import AccountEntry, AccountPayment
        pay, entry = AccountPayment.objects.get(account=self.shop), AccountEntry.objects.get(account=self.shop)
        self.assertEqual(self.client.delete(f"/api/accounts/{self.shop.id}/payments/{pay.id}/").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/accounts/{self.shop.id}/entries/{entry.id}/").status_code, 400)

    def test_partner_withdrawal_into_a_closed_year_is_refused(self):
        from partners.models import Partner
        partner = Partner.objects.create(name="فراس", share_percent=100)
        res = self.client.post("/api/partners/withdrawals/", {"partner": partner.id, "amount": "1", "date": self.day}, format="json")
        self.assertEqual(res.status_code, 400, res.content)

