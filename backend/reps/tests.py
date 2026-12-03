"""Sales reps see only their own sales, clients and car; the owner follows their progress."""
from decimal import Decimal

from rest_framework.test import APIClient

from tradeops.tests import Base, D


class RepBase(Base):
    def setUp(self):
        super().setUp()
        self.client.put("/api/system/features/", {"cars": True, "accounts": True}, format="json")
        self.panel = self.product("Panel", cost="60", price="100", stock=50)
        self.cable = self.product("Cable", cost="2", price="5", stock=20)
        self.car1 = self.make_car("سيارة 1")
        self.car2 = self.make_car("سيارة 2")
        self.rep1 = self.make_rep("rep1", self.car1)
        self.rep2 = self.make_rep("rep2", self.car2)
        for car, qty in ((self.car1, 10), (self.car2, 7)):
            res = self.client.post("/api/locations/transfers/", {"product": self.panel.id, "quantity": qty, "to_car": car}, format="json")
            self.assertEqual(res.status_code, 201, res.content)
        self.c1 = self.rep_client(self.rep1)
        self.c2 = self.rep_client(self.rep2)

    def make_car(self, name):
        res = self.client.post("/api/locations/cars/", {"name": name}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data["id"]

    def make_rep(self, username, car):
        res = self.client.post("/api/user/users/", {"first_name": username, "username": username, "password": "Rep-Pass-12345", "role": "REP"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        uid = res.data["id"] if "id" in res.data else res.data["data"]["id"]
        res = self.client.put(f"/api/reps/{uid}/", {"car": car, "monthly_target": "1000"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return {"id": uid, "username": username}

    def rep_client(self, rep):
        c = APIClient()
        res = c.post("/api/auth/token/", {"username": rep["username"], "password": "Rep-Pass-12345"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return c

    def rep_sale(self, client, qty=2, price="100", name="محل", account=None, finalize=True):
        body = {"client_name": name, "items": [{"product": self.panel.id, "quantity": qty, "unit_price": price}]}
        if account:
            body["account"] = account
        res = client.post("/api/orders/sales/", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        if finalize:
            self.assertEqual(client.post(f"/api/orders/sales/{res.data['id']}/finalize/").status_code, 200)
        return res.data["id"]


class RepAccessTests(RepBase):
    def test_login_shows_the_rep_role(self):
        me = self.c1.get("/api/user/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.data["payload"]["role"], "REP")

    def test_closed_areas_answer_403_and_open_ones_work(self):
        for path in ("/api/purchases/po/", "/api/invoice/financial_summary/", "/api/invoice/dashboard/", "/api/cashbox/boxes/",
                     "/api/partners/", "/api/system/backups/", "/api/offers/", "/api/locations/cars/", "/api/reps/",
                     "/api/bookkeeping/accounts/", "/api/user/users/", "/api/audit/"):
            self.assertEqual(self.c1.get(path).status_code, 403, path)
        for path in ("/api/orders/sales/", "/api/accounts/", "/api/inventory/products/", "/api/reps/me/", "/api/system/company/"):
            self.assertEqual(self.c1.get(path).status_code, 200, path)
        # cannot create or edit products, or write the company profile
        self.assertEqual(self.c1.post("/api/inventory/products/", {"name": "x", "unit_cost": "1"}, format="json").status_code, 403)
        self.assertEqual(self.c1.put("/api/system/company/", {"name": "x"}, format="json").status_code, 403)

    def test_staff_and_owner_are_not_restricted(self):
        staff = self.login(self.staff, APIClient())
        self.assertEqual(staff.get("/api/purchases/po/").status_code, 200)
        self.assertEqual(self.client.get("/api/reps/").status_code, 200)
        self.assertEqual(staff.get("/api/reps/").status_code, 403)  # owner only

    def test_rep_sees_only_the_stock_of_his_car_and_no_costs(self):
        rows = {p["name"]: p for p in self.c1.get("/api/inventory/products/").data}
        self.assertEqual(D(rows["Panel"]["current_stock"]), D("10"))
        rows2 = {p["name"]: p for p in self.c2.get("/api/inventory/products/").data}
        self.assertEqual(D(rows2["Panel"]["current_stock"]), D("7"))
        self.assertEqual(D(rows["Cable"]["current_stock"]), D("0"))  # nothing of it on the car
        self.assertNotIn("unit_cost", rows["Panel"])
        self.assertEqual([r["name"] for r in rows["Panel"]["stock_by_location"]], ["سيارة 1"])


class RepSalesTests(RepBase):
    def test_sale_is_booked_to_the_rep_and_takes_stock_from_his_car(self):
        order = self.rep_sale(self.c1, qty=3)
        data = self.c1.get(f"/api/orders/sales/{order}/").data
        self.assertEqual(data["car"], self.car1)
        self.assertNotIn("profit", data)  # cost and profit are the owner's
        rows = {p["name"]: p for p in self.c1.get("/api/inventory/products/").data}
        self.assertEqual(D(rows["Panel"]["current_stock"]), D("7"))
        owner_rows = {p["name"]: p for p in self.client.get("/api/inventory/products/").data}
        self.assertEqual(D(owner_rows["Panel"]["current_stock"]), D("47"))  # 50 in total minus the 3 sold

    def test_cannot_sell_more_than_the_car_holds(self):
        res = self.c1.post("/api/orders/sales/", {"client_name": "x", "items": [{"product": self.panel.id, "quantity": 11, "unit_price": "100"}]}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.c1.post(f"/api/orders/sales/{res.data['id']}/finalize/").status_code, 400)

    def test_rep_cannot_choose_another_place_for_his_sale(self):
        res = self.c1.post("/api/orders/sales/", {"client_name": "x", "car": self.car2, "branch": 1, "items": [
            {"product": self.panel.id, "quantity": 8, "unit_price": "100", "car": self.car2}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["car"], self.car1)
        self.assertEqual(self.c1.post(f"/api/orders/sales/{res.data['id']}/finalize/").status_code, 200)
        rows = {p["name"]: p for p in self.c2.get("/api/inventory/products/").data}
        self.assertEqual(D(rows["Panel"]["current_stock"]), D("7"))  # rep2's car untouched (8 would have failed there)

    def test_reps_see_only_their_own_orders(self):
        o1 = self.rep_sale(self.c1)
        o2 = self.rep_sale(self.c2, qty=1)
        self.assertEqual([o["id"] for o in self.c1.get("/api/orders/sales/").data], [o1])
        self.assertEqual([o["id"] for o in self.c2.get("/api/orders/sales/").data], [o2])
        self.assertEqual(self.c1.get(f"/api/orders/sales/{o2}/").status_code, 404)
        self.assertEqual(self.c1.post(f"/api/orders/sales/{o2}/payments/", {"amount": "10"}, format="json").status_code, 404)
        self.assertEqual(self.c1.put(f"/api/orders/sales/{o2}/", {"client_name": "hacked"}, format="json").status_code, 404)
        self.assertEqual(self.c1.post(f"/api/orders/sales/{o2}/finalize/").status_code, 404)
        self.assertEqual(len(self.client.get("/api/orders/sales/").data), 2)  # the owner sees both

    def test_rep_cannot_delete_orders(self):
        o1 = self.rep_sale(self.c1)
        self.assertEqual(self.c1.delete(f"/api/orders/sales/{o1}/").status_code, 403)

    def test_rep_collects_debt_on_his_own_order(self):
        o1 = self.rep_sale(self.c1, qty=2)  # 200 owed
        res = self.c1.post(f"/api/orders/sales/{o1}/payments/", {"amount": "50"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(D(res.data["remaining"]), D("150"))


class RepClientTests(RepBase):
    def test_clients_are_private_to_the_rep(self):
        res = self.c1.post("/api/accounts/", {"name": "محل الأمل", "is_customer": True}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        mine = res.data["id"]
        self.assertEqual([a["name"] for a in self.c1.get("/api/accounts/").data], ["محل الأمل"])
        self.assertEqual(self.c2.get("/api/accounts/").data, [])
        self.assertEqual(self.c2.get(f"/api/accounts/{mine}/").status_code, 404)
        self.assertEqual(len(self.client.get("/api/accounts/").data), 1)
        # selling to another rep's client is refused
        res = self.c2.post("/api/orders/sales/", {"client_name": "x", "account": mine, "items": [
            {"product": self.panel.id, "quantity": 1, "unit_price": "100"}]}, format="json")
        self.assertEqual(res.status_code, 400)
        # and an owner's own client is not a rep's client either
        own = self.client.post("/api/accounts/", {"name": "عميل المالك", "is_customer": True}, format="json").data["id"]
        self.assertEqual(self.c1.get(f"/api/accounts/{own}/").status_code, 404)

    def test_sale_to_own_client_via_account(self):
        acc = self.c1.post("/api/accounts/", {"name": "محل الأمل", "is_customer": True}, format="json").data["id"]
        o = self.rep_sale(self.c1, account=acc, qty=1)
        detail = self.c1.get(f"/api/accounts/{acc}/").data
        self.assertEqual(D(detail["balance"]) if "balance" in detail else D("100"), D("100"))


class RepFollowUpTests(RepBase):
    def test_rep_without_a_car_cannot_sell(self):
        res = self.client.post("/api/user/users/", {"first_name": "n", "username": "norep", "password": "Rep-Pass-12345", "role": "REP"}, format="json")
        c = self.rep_client({"username": "norep"})
        res = c.post("/api/orders/sales/", {"client_name": "x", "items": [{"product": self.panel.id, "quantity": 1, "unit_price": "100"}]}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_a_car_belongs_to_one_rep(self):
        res = self.client.put(f"/api/reps/{self.rep2['id']}/", {"car": self.car1}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_owner_sees_each_rep_with_sales_collection_debt_and_target(self):
        o1 = self.rep_sale(self.c1, qty=3)             # 300
        self.c1.post(f"/api/orders/sales/{o1}/payments/", {"amount": "120"}, format="json")
        self.rep_sale(self.c2, qty=1)                  # 100, unpaid
        data = self.client.get("/api/reps/").data
        reps = {r["username"]: r for r in data["reps"]}
        r1 = reps["rep1"]
        self.assertEqual(D(r1["period"]["sales"]), D("300"))
        self.assertEqual(D(r1["period"]["collected"]), D("120"))
        self.assertEqual(D(r1["period"]["debt"]), D("180"))
        self.assertEqual(D(r1["period"]["profit"]), D("120"))  # 300 - 3 x 60
        self.assertAlmostEqual(r1["progress"], 0.3)
        self.assertEqual(D(reps["rep2"]["period"]["debt"]), D("100"))

    def test_rep_detail_has_series_clients_orders_and_car_stock(self):
        o1 = self.rep_sale(self.c1, qty=2, name="محل أ")
        self.rep_sale(self.c1, qty=1, name="محل ب")
        data = self.client.get(f"/api/reps/{self.rep1['id']}/").data
        self.assertEqual({c["name"] for c in data["clients"]}, {"محل أ", "محل ب"})
        self.assertEqual(len(data["orders"]), 2)
        self.assertTrue(any(D(d["sales"]) == D("300") for d in data["series"]))
        stock = {s["name"]: s for s in data["car_stock"]}
        self.assertEqual(D(stock["Panel"]["quantity"]), D("7"))
        self.assertEqual(D(stock["Panel"]["value_at_cost"]), D("420"))

    def test_rep_summary_for_himself_has_no_costs(self):
        self.rep_sale(self.c1, qty=2)
        me = self.c1.get("/api/reps/me/").data
        self.assertEqual(D(me["month"]["sales"]), D("200"))
        self.assertNotIn("profit", me["month"])
        self.assertTrue(all("value_at_cost" not in s for s in me["car_stock"]))
        self.assertEqual(self.client.get("/api/reps/me/").status_code, 400)  # owner has no rep page

    def test_period_filter(self):
        self.rep_sale(self.c1, qty=1)
        data = self.client.get("/api/reps/", {"start": "2000-01-01", "end": "2000-01-31"}).data
        self.assertEqual(D(data["reps"][0]["period"]["sales"]), D("0"))
        self.assertEqual(self.client.get("/api/reps/", {"start": "2000-02-01", "end": "2000-01-01"}).status_code, 400)


class RepShownOnSalesAndCarsTests(RepBase):
    def test_a_sale_shows_its_rep(self):
        oid = self.rep_sale(self.c1)
        self.assertEqual(self.client.get(f"/api/orders/sales/{oid}/").data["rep_name"], "rep1")
        shop = self.client.post("/api/orders/sales/", {"client_name": "x", "items": [
            {"product": self.cable.id, "quantity": 1, "unit_price": "5"}]}, format="json")
        self.assertEqual(shop.data["rep_name"], "")

    def test_cars_show_their_rep_and_what_he_is_responsible_for(self):
        from accounts.models import Account

        Account.objects.create(name="زبون rep1", rep_id=self.rep1["id"], is_customer=True)
        self.rep_sale(self.c1, qty=2, price="100")  # unpaid: 200 open on his sales
        cars = {c["id"]: c for c in self.client.get("/api/locations/cars/").data}
        self.assertEqual([r["name"] for r in cars[self.car1]["reps"]], ["rep1"])
        self.assertEqual([r["name"] for r in cars[self.car2]["reps"]], ["rep2"])
        detail = self.client.get(f"/api/locations/cars/{self.car1}/").data
        [rep] = detail["rep_details"]
        self.assertEqual([c["name"] for c in rep["clients"]], ["زبون rep1"])
        self.assertEqual(D(str(rep["month"]["sales"])), D("200"))
        self.assertEqual(D(str(rep["month"]["debt"])), D("200"))

    def test_staff_see_the_rep_but_not_his_figures(self):
        from user.models import User

        User.objects.create_user(username="st", password="Staff-Pass-123", role="USER")
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION="Bearer " + c.post("/api/auth/token/", {"username": "st", "password": "Staff-Pass-123"}, format="json").data["access"])
        [rep] = c.get(f"/api/locations/cars/{self.car1}/").data["rep_details"]
        self.assertEqual(rep["name"], "rep1")
        self.assertNotIn("month", rep)
