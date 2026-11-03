"""ShamCash: every payment is cash or ShamCash, and ShamCash has its own USD and SYP balances."""
from datetime import date

from partners.models import Partner

from .tests import Base, D


class ShamCashTests(Base):
    def setUp(self):
        super().setUp()
        self.client.put("/api/system/features/", {"accounts": True, "money_boxes": True, "partners": True, "shamcash": True},
                        format="json")

    def boxes(self):
        data = self.client.get("/api/cashbox/boxes/").data
        return {(r["method"], r["currency"]): D(r["balance"]) for r in data}

    def sale(self, qty=2, price="150"):
        p = self.product(stock=50, cost="100", price=price)
        order = self.order(p, qty=qty, price=price)
        self.assertEqual(self.client.post(f"/api/orders/sales/{order}/finalize/").status_code, 200)
        return order

    def test_four_boxes_exist_and_start_empty(self):
        boxes = self.boxes()
        self.assertEqual(set(boxes), {("CASH", "USD"), ("CASH", "SYP"), ("SHAMCASH", "USD"), ("SHAMCASH", "SYP")})
        self.assertTrue(all(v == 0 for v in boxes.values()))

    def test_customer_payment_by_shamcash_goes_to_its_wallet_only(self):
        order = self.sale(qty=2)  # 300
        res = self.client.post(f"/api/orders/sales/{order}/payments/",
                               {"amount": "100", "method": "SHAMCASH"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "50"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)  # no method = cash, as before
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("100"))
        self.assertEqual(boxes[("CASH", "USD")], D("50"))

    def test_shamcash_payment_in_syp(self):
        order = self.sale(qty=2)
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {
            "currency": "SYP", "method": "SHAMCASH", "paid_amount": "1300000", "exchange_rate": "13000",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)  # 100 USD
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "SYP")], D("1300000"))
        self.assertEqual(boxes[("CASH", "SYP")], D("0"))
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("0"))

    def test_unknown_method_is_rejected(self):
        order = self.sale()
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "10", "method": "PAYPAL"},
                               format="json")
        self.assertEqual(res.status_code, 400, res.content)

    def test_shamcash_needs_the_money_boxes_module(self):
        order = self.sale()
        self.client.put("/api/system/features/", {"money_boxes": False}, format="json")
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "10", "method": "SHAMCASH"},
                               format="json")
        self.assertEqual(res.status_code, 403, res.content)
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "10"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)  # plain cash keeps working

    def test_supplier_payment_expense_income_and_withdrawal_by_shamcash(self):
        p = self.product(stock=0)
        po = self.client.post("/api/purchases/po/", {
            "supplier": "Sun Co", "items": [{"product": p.id, "quantity": 10, "unit_cost": "100"}],
        }, format="json")
        self.assertEqual(po.status_code, 201, po.content)
        res = self.client.post(f"/api/purchases/po/{po.data["id"]}/add-payment/",
                               {"amount": "400", "method": "SHAMCASH"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        res = self.client.post("/api/invoice/expenses/", {
            "type": "EXPENSE", "category": "RENT", "description": "rent", "amount": "30", "method": "SHAMCASH",
            "date": str(date.today()),
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        res = self.client.post("/api/invoice/expenses/", {
            "type": "INCOME", "category": "OTHER_INCOME", "description": "extra", "amount": "5",
            "date": str(date.today()),
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        partner = Partner.objects.create(name="Feras", share_percent=D("100"))
        res = self.client.post("/api/partners/withdrawals/", {
            "partner": partner.pk, "amount": "20", "method": "SHAMCASH",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("-450"))  # 400 + 30 + 20 out
        self.assertEqual(boxes[("CASH", "USD")], D("5"))

    def test_account_lump_sum_by_shamcash_is_spread_and_counted_in_the_wallet(self):
        acc = self.client.post("/api/accounts/", {"name": "Ahmad"}, format="json").data["id"]
        p = self.product(stock=50, price="20")
        for _ in range(2):
            res = self.client.post("/api/orders/sales/", {
                "client_name": "Ahmad", "account": acc,
                "items": [{"product": p.id, "quantity": 5, "unit_price": "20"}],
            }, format="json")
            self.client.post(f"/api/orders/sales/{res.data['id']}/finalize/")
        res = self.client.post(f"/api/accounts/{acc}/payments/",
                               {"direction": "IN", "amount": "130", "method": "SHAMCASH"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("130"))  # once, not once per order part
        self.assertEqual(boxes[("CASH", "USD")], D("0"))

    def test_cash_refund_comes_out_of_the_method_chosen(self):
        order = self.sale(qty=2)  # 300, paid 300 by ShamCash
        self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "300", "method": "SHAMCASH"},
                         format="json")
        item = self.client.get(f"/api/orders/sales/{order}/").data["items"][0]["id"]
        res = self.client.post(f"/api/orders/sales/{order}/returns/", {
            "lines": [{"item": item, "quantity": 1}], "money_action": "refund", "method": "SHAMCASH",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("150"))  # 300 in, 150 given back
        self.assertEqual(boxes[("CASH", "USD")], D("0"))

    def test_transfer_between_cash_and_shamcash(self):
        self.client.post("/api/cashbox/entries/", {"currency": "USD", "kind": "DEPOSIT", "amount": "500"},
                         format="json")
        res = self.client.post("/api/cashbox/transfers/", {
            "currency": "USD", "from_method": "CASH", "to_method": "SHAMCASH", "amount": "200",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("CASH", "USD")], D("300"))
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("200"))
        # can't move more than the box holds, can't move to itself
        res = self.client.post("/api/cashbox/transfers/", {
            "currency": "USD", "from_method": "SHAMCASH", "to_method": "CASH", "amount": "250",
        }, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        res = self.client.post("/api/cashbox/transfers/", {
            "currency": "USD", "from_method": "CASH", "to_method": "CASH", "amount": "10",
        }, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        # a transfer is not income or expense
        flow = self.client.get("/api/reports/financials/?period=daily").data["cash_flow"]["USD"]
        self.assertEqual(D(flow["in"]), D("500"))
        self.assertEqual(D(flow["out"]), D("0"))

    def test_transfer_can_be_edited_and_statement_lists_both_sides(self):
        self.client.post("/api/cashbox/entries/", {"currency": "USD", "kind": "DEPOSIT", "amount": "500"},
                         format="json")
        self.client.post("/api/cashbox/transfers/", {
            "currency": "USD", "from_method": "CASH", "to_method": "SHAMCASH", "amount": "200",
        }, format="json")
        rows = self.client.get("/api/cashbox/statement/?currency=USD&method=SHAMCASH").data
        self.assertEqual([r["kind"] for r in rows], ["transfer_in"])
        ref = rows[0]["ref"]
        res = self.client.put("/api/cashbox/movements/", {
            "ref": ref, "currency": "USD", "amount": "250", "date": str(date.today()), "note": "fixed",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("CASH", "USD")], D("250"))
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("250"))

    def test_shamcash_deposit_withdrawal_and_exchange_stay_in_the_wallet(self):
        res = self.client.post("/api/cashbox/entries/", {
            "currency": "USD", "kind": "DEPOSIT", "amount": "100", "method": "SHAMCASH",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        res = self.client.post("/api/cashbox/entries/", {
            "currency": "USD", "kind": "WITHDRAWAL", "amount": "150", "method": "SHAMCASH",
        }, format="json")
        self.assertEqual(res.status_code, 400, res.content)  # more than the wallet holds
        res = self.client.post("/api/cashbox/exchanges/", {
            "method": "SHAMCASH", "from_currency": "USD", "from_amount": "40", "rate": "13000",
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("60"))
        self.assertEqual(boxes[("SHAMCASH", "SYP")], D("520000"))
        self.assertEqual(boxes[("CASH", "SYP")], D("0"))

    def test_opening_stock_paid_by_shamcash(self):
        res = self.client.post("/api/inventory/products/", {
            "name": "Inverter", "unit_cost": "50", "selling_price": "80", "current_stock": 4,
            "opening_payment": {"amount": "200", "method": "SHAMCASH"},
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        boxes = self.boxes()
        self.assertEqual(boxes[("SHAMCASH", "USD")], D("-200"))
        self.assertEqual(boxes[("CASH", "USD")], D("0"))

    def test_journal_and_cash_flow_show_the_method(self):
        order = self.sale(qty=2)
        self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "100", "method": "SHAMCASH"},
                         format="json")
        self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "40"}, format="json")
        rows = self.client.get("/api/invoice/journal/").data
        self.assertEqual(sorted(r["method"] for r in rows), ["CASH", "SHAMCASH"])
        flow = self.client.get("/api/reports/financials/?period=daily").data["cash_flow"]["USD"]
        self.assertEqual(D(flow["in"]), D("140"))  # both wallets count as income
        self.assertEqual(D(flow["methods"]["SHAMCASH"]["in"]), D("100"))
        self.assertEqual(D(flow["methods"]["CASH"]["in"]), D("40"))

    def test_box_warning_names_the_shamcash_wallet(self):
        order = self.sale()
        p = self.product(stock=0)
        po = self.client.post("/api/purchases/po/", {
            "supplier": "Sun Co", "items": [{"product": p.id, "quantity": 1, "unit_cost": "100"}],
        }, format="json")
        res = self.client.post(f"/api/purchases/po/{po.data["id"]}/add-payment/",
                               {"amount": "50", "method": "SHAMCASH"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        from urllib.parse import unquote
        self.assertIn("شام كاش", unquote(res["X-Box-Warning"]))
        self.assertIsNotNone(order)

    def test_shamcash_can_be_switched_off(self):
        order = self.sale()
        self.client.put("/api/system/features/", {"shamcash": False}, format="json")
        res = self.client.post(f"/api/orders/sales/{order}/payments/", {"amount": "10", "method": "SHAMCASH"},
                               format="json")
        self.assertEqual(res.status_code, 403, res.content)
        rows = self.client.get("/api/cashbox/boxes/").data
        self.assertTrue(all(r["method"] == "CASH" for r in rows))
        res = self.client.post("/api/cashbox/transfers/", {"currency": "USD", "from_method": "CASH",
                               "to_method": "SHAMCASH", "amount": "1"}, format="json")
        self.assertEqual(res.status_code, 403, res.content)
