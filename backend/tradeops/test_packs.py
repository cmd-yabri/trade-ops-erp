"""Packs (carton > box > small box > piece): stock stays in base units, lines remember how they were typed."""
from .tests import Base, D

# carton = 5 boxes, box = 10 small boxes, small box = 5 pieces  ->  small box x5, box x50, carton x250
PACKS = [{"name": "علبة صغيرة", "factor": "5"}, {"name": "علبة", "factor": "50"},
         {"name": "كرتونة", "factor": "250", "price": "55"}]


class PackTests(Base):
    def make_product(self, packs=PACKS, **extra):
        res = self.client.post("/api/inventory/products/", {
            "name": "بسكويت", "unit": "قطعة", "unit_cost": "0.2", "selling_price": "0.25",
            "current_stock": 500, "reorder_threshold": 10, "packs": packs, **extra}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_product_keeps_its_packs_sorted_by_size(self):
        data = self.make_product(packs=list(reversed(PACKS)))
        self.assertEqual([p["name"] for p in data["packs"]], ["علبة صغيرة", "علبة", "كرتونة"])
        again = self.client.get(f"/api/inventory/products/{data['id']}/").data
        self.assertEqual(D(again["packs"][2]["price"]), D("55"))

    def test_packs_can_be_replaced_and_cleared(self):
        data = self.make_product()
        url = f"/api/inventory/products/{data['id']}/"
        base = {"name": "بسكويت", "unit_cost": "0.2", "selling_price": "0.25"}
        res = self.client.put(url, {**base, "packs": [{"name": "كرتونة", "factor": "100"}]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([(p["name"], D(p["factor"])) for p in res.data["packs"]], [("كرتونة", D("100"))])
        self.assertEqual(self.client.put(url, {**base, "name": "x"}, format="json").data["packs"][0]["name"], "كرتونة")  # untouched
        self.assertEqual(self.client.put(url, {**base, "packs": []}, format="json").data["packs"], [])

    def test_bad_packs_are_refused(self):
        for bad in ([{"name": "x", "factor": "1"}], [{"name": "x", "factor": "0"}], [{"name": " ", "factor": "5"}],
                    [{"name": "a", "factor": "5"}, {"name": "A", "factor": "6"}],
                    [{"name": "a", "factor": "2.5"}],  # whole-number product
                    [{"name": str(i), "factor": str(i + 2)} for i in range(7)]):
            res = self.client.post("/api/inventory/products/", {"name": "p", "unit_cost": "1", "selling_price": "2",
                                                                 "packs": bad}, format="json")
            self.assertEqual(res.status_code, 400, bad)

    def test_sale_in_cartons_moves_stock_in_pieces_and_keeps_the_pack(self):
        p = self.make_product()
        # 2 cartons at $55 each = 500 pieces at $0.22
        res = self.client.post("/api/orders/sales/", {"client_name": "Ali", "items": [
            {"product": p["id"], "quantity": 500, "unit_price": "0.22", "pack_name": "كرتونة", "pack_factor": "250"}]},
            format="json")
        self.assertEqual(res.status_code, 201, res.content)
        line = res.data["items"][0]
        self.assertEqual((line["pack_name"], D(line["pack_factor"]), D(line["total_price"])), ("كرتونة", D("250"), D("110")))
        self.assertEqual(self.client.post(f"/api/orders/sales/{res.data['id']}/finalize/").status_code, 200)
        self.assertEqual(D(self.client.get(f"/api/inventory/products/{p['id']}/").data["current_stock"]), D("0"))

    def test_line_total_is_rounded_to_cents_for_odd_pack_prices(self):
        p = self.make_product(packs=[{"name": "دزينة", "factor": "12"}])
        # 3 dozens at $7 each: per piece 0.5833 x 36 = 20.9988 -> $21.00 and not 20.9988
        res = self.client.post("/api/orders/sales/", {"client_name": "Ali", "items": [
            {"product": p["id"], "quantity": 36, "unit_price": "0.5833", "pack_name": "دزينة", "pack_factor": "12"}]},
            format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(D(res.data["grand_total"]), D("21.00"))

    def test_unknown_or_mismatched_pack_is_refused(self):
        p = self.make_product()
        for bad in ({"pack_name": "palette", "pack_factor": "9"}, {"pack_name": "كرتونة", "pack_factor": "100"},
                    {"pack_name": "", "pack_factor": "5"}):
            res = self.client.post("/api/orders/sales/", {"client_name": "Ali", "items": [
                {"product": p["id"], "quantity": 5, "unit_price": "1", **bad}]}, format="json")
            self.assertEqual(res.status_code, 400, bad)

    def test_purchase_in_cartons_keeps_the_pack_and_receives_in_pieces(self):
        p = self.make_product()
        res = self.client.post("/api/purchases/po/", {"supplier": "S", "items": [
            {"product": p["id"], "quantity": 250, "unit_cost": "0.18", "pack_name": "كرتونة", "pack_factor": "250"}]},
            format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["items"][0]["pack_name"], "كرتونة")
        self.assertEqual(self.client.post(f"/api/purchases/po/{res.data['id']}/receive/").status_code, 200)
        self.assertEqual(D(self.client.get(f"/api/inventory/products/{p['id']}/").data["current_stock"]), D("750"))

    def test_offer_keeps_pack_when_it_becomes_a_sale(self):
        p = self.make_product()
        offer = self.client.post("/api/offers/", {"client_name": "Ali", "items": [
            {"product": p["id"], "quantity": 250, "unit_price": "0.22", "pack_name": "كرتونة", "pack_factor": "250"}]},
            format="json")
        self.assertEqual(offer.status_code, 201, offer.content)
        res = self.client.post(f"/api/offers/{offer.data['id']}/accept/")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["sales_order"]["items"][0]["pack_name"], "كرتونة")


class PackMoneyTests(Base):
    """A line typed in packs is priced per pack: 50 cartons at 8.00 make 400.00, not 1200 x 0.3333 = 399.96."""

    def setUp(self):
        super().setUp()
        res = self.client.post("/api/inventory/products/", {
            "name": "كاسة", "unit_cost": "0.2", "selling_price": "0.35", "current_stock": 0, "reorder_threshold": 0,
            "packs": [{"name": "كرتونة", "factor": "24", "price": "8"}]}, format="json")
        self.p = res.data["id"]
        po = self.client.post("/api/purchases/po/", {"supplier": "S", "items": [
            {"product": self.p, "quantity": 3600, "unit_cost": "0.2778", "pack_name": "كرتونة", "pack_factor": "24"}]}, format="json")
        self.po = po.data
        self.client.post(f"/api/purchases/po/{po.data['id']}/receive/")

    def test_sale_purchase_and_offer_lines_are_exact_in_packs(self):
        self.assertEqual(D(self.po["total_cost"]), D("1000.50"))  # 150 cartons x 6.67
        res = self.client.post("/api/orders/sales/", {"client_name": "x", "items": [
            {"product": self.p, "quantity": 1200, "unit_price": "0.3333", "pack_name": "كرتونة", "pack_factor": "24"}]}, format="json")
        self.assertEqual(D(res.data["grand_total"]), D("400"))
        offer = self.client.post("/api/offers/", {"client_name": "x", "items": [
            {"product": self.p, "quantity": 1200, "unit_price": "0.3333", "pack_name": "كرتونة", "pack_factor": "24"}]}, format="json")
        self.assertEqual(D(offer.data["items"][0]["total_price"]), D("400"))

    def test_returning_cartons_gives_back_the_carton_price(self):
        oid = self.client.post("/api/orders/sales/", {"client_name": "x", "items": [
            {"product": self.p, "quantity": 1200, "unit_price": "0.3333", "pack_name": "كرتونة", "pack_factor": "24"}]}, format="json").data["id"]
        self.client.post(f"/api/orders/sales/{oid}/finalize/")
        item = self.client.get(f"/api/orders/sales/{oid}/").data["items"][0]["id"]
        self.client.post(f"/api/orders/sales/{oid}/returns/", {"lines": [{"item": item, "quantity": 240}]}, format="json")
        order = self.client.get(f"/api/orders/sales/{oid}/").data
        self.assertEqual((D(order["returned_total"]), D(order["net_total"])), (D("80"), D("320")))

    def test_piece_lines_are_unchanged(self):
        res = self.client.post("/api/orders/sales/", {"client_name": "x", "items": [
            {"product": self.p, "quantity": 7, "unit_price": "0.35"}]}, format="json")
        self.assertEqual(D(res.data["grand_total"]), D("2.45"))
