"""End-to-end run of the whole app through its real HTTP API, as the owner, staff, two reps and their phones.

    .venv\\Scripts\\python.exe tools\\e2e\\run_e2e.py            (from the repo root)
    .venv\\Scripts\\python.exe tools\\e2e\\run_e2e.py --keep     (keep the server running afterwards to look around)

It starts its OWN server and fake Supabase on free ports with a brand-new throwaway database (never a real
install, never the dev data), runs every scenario, prints PASS/FAIL per check, cleans up, and exits 1 on any
failure. Sections for modules a product does not have (equipment loans, phone sync) are skipped.

Every check here comes from a real bug or a rule agreed with the client (December 2026): pack prices, closed
fiscal years, rep isolation and car stock, rep phone sales, owner approvals, equipment repairs.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from datetime import date
from decimal import Decimal as D
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend"
PY = ROOT / ".venv" / "Scripts" / "python.exe"
if not PY.exists():
    PY = Path(sys.executable)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, str(BACKEND))

FAILS: list[str] = []
PASSES = 0


def check(name: str, ok: bool, detail="") -> bool:
    global PASSES
    if ok:
        PASSES += 1
        print(f"  PASS  {name}")
    else:
        FAILS.append(name)
        print(f"  FAIL  {name}  {str(detail)[:300]}")
    return ok


def section(title: str):
    print(f"\n== {title}")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Client:
    def __init__(self, base: str, token: str | None = None, key: str | None = None):
        self.base, self.token, self.key = base.rstrip("/"), token, key

    def call(self, method: str, path: str, body=None):
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if self.key:
            headers["apikey"] = self.key
            headers["Authorization"] = f"Bearer {self.key}"
        req = urllib.request.Request(self.base + path, method=method, headers=headers,
                                     data=None if body is None else json.dumps(body).encode())
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                raw = res.read()
                return res.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as exc:
            raw = exc.read()
            try:
                return exc.code, json.loads(raw)
            except ValueError:
                return exc.code, raw[:300].decode("utf-8", "replace")

    def get(self, path):
        return self.call("GET", path)

    def post(self, path, body=None):
        return self.call("POST", path, body if body is not None else {})

    def put(self, path, body):
        return self.call("PUT", path, body)


def login(api: str, username: str, password: str) -> Client:
    code, data = Client(api).post("/api/auth/token/", {"username": username, "password": password})
    assert code == 200, (username, code, data)
    return Client(api, data["access"])


def rows(data):
    return data.get("results", data) if isinstance(data, dict) else data


def wait_http(url: str, seconds=60) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        try:
            urllib.request.urlopen(url, timeout=3)
            return True
        except urllib.error.HTTPError:
            return True  # the server answers
        except Exception:  # noqa: BLE001
            time.sleep(0.5)
    return False


# --- the phone, in Python (same protocol as frontend/mobile and frontend/admin) --------------------------------
class Phone:
    def __init__(self, link: str):
        token = link.split("#pair=")[1]
        self.p = json.loads(base64.urlsafe_b64decode(token + "=" * (-len(token) % 4)))
        self.relay = Client(self.p["u"], key=self.p["k"])
        self.n = 0

    def _push(self, payload: dict) -> str:
        from sync import crypto

        action_id = str(uuid.uuid4())
        code, res = self.relay.post("/rest/v1/rpc/device_push", {
            "p_device": self.p["d"], "p_secret": self.p["s"], "p_id": action_id,
            "p_payload": crypto.encrypt(self.p["c"], f"action:{action_id}", payload)})
        assert code == 200 and res.get("ok"), res
        return action_id

    def sell(self, items, payment=None, client="زبون", account=None) -> str:
        self.n += 1
        return self._push({"kind": "sale", "v": 1, "ref": f"{self.p['r']}-{self.n:04d}", "client_name": client,
                           "client_phone": "", "account": account, "entered_at": date.today().isoformat() + "T10:00:00",
                           "discount": 0, "items": items, "payment": payment})

    def decide(self, target: str, decision: str) -> str:
        self.n += 1
        return self._push({"kind": "decide", "v": 1, "ref": f"{self.p['r']}-{self.n:04d}", "target": target,
                           "decision": decision, "note": ""})

    def pull(self, action_ids=()):
        code, res = self.relay.post("/rest/v1/rpc/device_pull", {"p_device": self.p["d"], "p_secret": self.p["s"],
                                                                 "p_versions": {}, "p_actions": list(action_ids)})
        assert code == 200 and res.get("ok"), res
        return res

    def feed(self, name: str, key: str = "c"):
        from sync import crypto

        for f in self.pull()["feeds"]:
            if f["name"] == name:
                return crypto.decrypt(self.p[key], f"feed:{name}", f["payload"])
        return None

    def feed_names(self):
        return [f["name"] for f in self.pull()["feeds"]]

    def result(self, action_id: str):
        from sync import crypto

        for a in self.pull([action_id])["actions"]:
            r = crypto.decrypt(self.p["c"], f"result:{action_id}", a["result"]) if a.get("result") else None
            return a["status"], r
        return None, None


# --- scenarios --------------------------------------------------------------------------------------------------
def run(api: str, supa: str):
    anon = Client(api)
    section("First run: owner account, company, modules")
    code, _ = anon.post("/api/user/signup/", {"first_name": "المالك", "username": "owner", "password": "Owner-Pass1"})
    check("first-run signup creates the owner", code in (200, 201), code)
    own = login(api, "owner", "Owner-Pass1")
    code, _ = anon.post("/api/user/signup/", {"first_name": "x", "username": "x2", "password": "Owner-Pass1"})
    check("a second signup is refused", code in (400, 403), code)
    own.put("/api/system/company/", {"name": "شركة التجربة"})
    code, feats = own.put("/api/system/features/", {"cars": True, "accounts": True, "money_boxes": True, "accounting": True})
    check("modules switched on", code == 200, feats)

    section("Users and roles")
    users = {}
    for username, role in (("salma", "USER"), ("rep1", "REP"), ("rep2", "REP")):
        code, data = own.post("/api/user/users/", {"first_name": username, "username": username, "password": "Test-Pass-123", "role": role})
        users[username] = (data.get("id") or data.get("data", {}).get("id")) if isinstance(data, dict) else None
        check(f"create {role} {username}", code == 201 and users[username], data)
    staff = login(api, "salma", "Test-Pass-123")

    section("Products and pack (carton) prices")
    code, cone = own.post("/api/inventory/products/", {"name": "قمع", "unit_cost": "0.2", "selling_price": "0.5", "current_stock": 500, "reorder_threshold": 10})
    check("create product", code == 201, cone)
    code, cup = own.post("/api/inventory/products/", {"name": "كاسة", "unit_cost": "0.2", "selling_price": "0.35", "current_stock": 2400,
                                                       "reorder_threshold": 0, "packs": [{"name": "كرتونة", "factor": "24", "price": "8"}]})
    check("create product with a carton of 24", code == 201, cup)
    code, so = own.post("/api/orders/sales/", {"client_name": "سوبرماركت", "items": [
        {"product": cup["id"], "quantity": 1200, "unit_price": "0.3333", "pack_name": "كرتونة", "pack_factor": "24"}]})
    check("50 cartons at 8.00 = 400.00 (not 399.96)", code == 201 and D(str(so["grand_total"])) == D("400"), so.get("grand_total") if isinstance(so, dict) else so)
    check("staff cannot see profit", "profit" not in (staff.get(f"/api/orders/sales/{so['id']}/")[1] or {}))

    section("Money rules")
    code, big = own.post("/api/orders/sales/", {"client_name": "x", "items": [{"product": cone["id"], "quantity": 99999, "unit_price": "0.5"}]})
    sold_out = code >= 400 or own.post(f"/api/orders/sales/{big['id']}/finalize/")[0] >= 400
    check("selling more than the stock is refused", sold_out, code)
    code, s2 = own.post("/api/orders/sales/", {"client_name": "y", "items": [{"product": cone["id"], "quantity": 10, "unit_price": "0.5"}]})
    own.post(f"/api/orders/sales/{s2['id']}/finalize/")
    code, _ = own.post(f"/api/orders/sales/{s2['id']}/payments/", {"amount": "100"})
    check("paying more than the bill is refused", code >= 400, code)
    code, _ = own.post(f"/api/orders/sales/{s2['id']}/payments/", {"amount": "5"})
    check("paying the bill works", code in (200, 201), code)

    section("Cars and reps")
    code, car1 = own.post("/api/locations/cars/", {"name": "سيارة 1"})
    code2, car2 = own.post("/api/locations/cars/", {"name": "سيارة 2"})
    check("create two cars", code == 201 and code2 == 201)
    for rep, car in (("rep1", car1["id"]), ("rep2", car2["id"])):
        code, data = own.put(f"/api/reps/{users[rep]}/", {"car": car, "monthly_target": "1000"})
        check(f"assign {rep} to a car", code == 200, data)
    code, _ = own.post("/api/locations/transfers/", {"product": cone["id"], "quantity": 60, "to_car": car1["id"]})
    check("load 60 cones onto car 1", code == 201, code)
    r1, r2 = login(api, "rep1", "Test-Pass-123"), login(api, "rep2", "Test-Pass-123")
    stock = {p["name"]: D(str(p["current_stock"])) for p in rows(r1.get("/api/inventory/products/")[1])}
    check("rep1 sees only his car's stock (60 cones)", stock.get("قمع") == D("60"), stock)
    code, client1 = r1.post("/api/accounts/", {"name": "دكان أبو علي", "is_customer": True})
    check("rep1 adds his own client", code == 201, client1)
    code, rs = r1.post("/api/orders/sales/", {"client_name": "دكان أبو علي", "account": client1["id"],
                                               "items": [{"product": cone["id"], "quantity": 5, "unit_price": "0.5"}]})
    check("rep1 sells from his car", code == 201 and rs.get("car") == car1["id"], rs)
    r1.post(f"/api/orders/sales/{rs['id']}/finalize/")
    sale = own.get(f"/api/orders/sales/{rs['id']}/")[1]
    check("the sale shows its rep", sale.get("rep_name") == "rep1", sale.get("rep_name"))
    code, _ = r2.post("/api/orders/sales/", {"client_name": "x", "account": client1["id"], "items": [{"product": cone["id"], "quantity": 1, "unit_price": "0.5"}]})
    check("rep2 cannot sell to rep1's client", code >= 400, code)
    check("rep2 cannot open rep1's sale", r2.get(f"/api/orders/sales/{rs['id']}/")[0] == 404)
    check("a rep cannot open the cars page", r1.get("/api/locations/cars/")[0] == 403)
    cars = {c["name"]: c for c in own.get("/api/locations/cars/")[1]}
    check("cars list their rep", [r["name"] for r in cars["سيارة 1"].get("reps", [])] == ["rep1"], cars["سيارة 1"].get("reps"))
    detail = own.get(f"/api/locations/cars/{car1['id']}/")[1]
    reps = detail.get("rep_details") or [{}]
    check("car details: the rep's clients and month", [c["name"] for c in reps[0].get("clients", [])] == ["دكان أبو علي"]
          and D(str(reps[0].get("month", {}).get("sales", 0))) == D("2.5"), reps)
    check("staff see the rep but not his figures", "month" not in (staff.get(f"/api/locations/cars/{car1['id']}/")[1].get("rep_details") or [{}])[0])

    section("Closed fiscal year")
    years = own.get("/api/bookkeeping/years/")
    if years[0] == 200:
        first = years[1]["years"][0]
        last_year = date.today().year - 1
        own.put(f"/api/bookkeeping/years/{first['id']}/", {"start": f"{last_year}-01-01", "end": f"{last_year}-12-31"})
        day = f"{last_year}-05-05"
        code, _ = own.post("/api/cashbox/entries/", {"currency": "USD", "kind": "DEPOSIT", "amount": "500", "date": day})
        check("cash entry in an open year", code == 201, code)
        code, res = own.post(f"/api/bookkeeping/years/{first['id']}/close/")
        check("close last year", code in (200, 201), res)
        code, _ = own.post("/api/cashbox/entries/", {"currency": "USD", "kind": "DEPOSIT", "amount": "1", "date": day})
        check("cash entry into the closed year is refused", code == 400, code)
        code, _ = own.post(f"/api/accounts/{client1['id']}/entries/", {"kind": "DEBIT", "amount": "1", "date": day})
        check("account entry into the closed year is refused", code == 400, code)
    else:
        print("  skip  (no accounting module)")

    section("Equipment loans (fridges / glasses)")
    code, types = own.get("/api/loans/types/")
    if code == 200:
        glass = next(t for t in types if t["kind"] == "GLASS")
        own.put(f"/api/loans/types/{glass['id']}/", {"owned": 100})
        code, loan = own.post("/api/loans/", {"customer_name": "كافيه", "equipment": glass["id"], "quantity": 10})
        check("lend 10 glasses", code == 201, loan)
        tomorrow = date.fromordinal(date.today().toordinal() + 1).isoformat()
        code, _ = own.post("/api/loans/", {"customer_name": "x", "equipment": glass["id"], "quantity": 1, "date_out": tomorrow})
        check("a loan dated in the future is refused", code == 400, code)
        code, _ = own.post(f"/api/loans/{loan['id']}/returns/", {"quantity": 3, "status": "DAMAGED"})
        check("3 come back damaged", code == 201, code)
        code, _ = own.post(f"/api/loans/types/{glass['id']}/repairs/", {"quantity": 2, "outcome": "REPAIRED"})
        check("repair 2 of them", code == 201, code)
        t = {x["name"]: x for x in own.get("/api/loans/types/")[1]}[glass["name"]]
        check("1 still damaged, 7 out, 92 available", (t.get("damaged"), t.get("with_customers"), t.get("available")) == (1, 7, 92), t)
        code, _ = own.post(f"/api/loans/types/{glass['id']}/repairs/", {"quantity": 5, "outcome": "REPAIRED"})
        check("cannot repair more than are damaged", code == 400, code)
    else:
        print("  skip  (no equipment module)")

    section("Phones (Nuqta Sync through the fake Supabase)")
    code, _ = own.get("/api/sync/settings/")
    if code != 200:
        print("  skip  (no phone sync in this product)")
        return
    code, res = own.put("/api/sync/settings/", {"supabase_url": supa, "anon_key": "sb_publishable_dev", "service_key": "sb_secret_dev",
                                                 "app_url": "http://127.0.0.1:1", "admin_app_url": "http://127.0.0.1:2", "enabled": True})
    check("sync settings saved", code == 200, res)
    links = {}
    for who, role in (("rep1", "sales"), ("owner", "admin")):
        uid = users.get(who) or next(u["id"] for u in own.get("/api/user/users/")[1] if u["username"] == who)
        code, d = own.post("/api/sync/devices/", {"user": uid, "name": f"هاتف {who}", "role": role})
        check(f"pair {who}'s phone ({role})", code == 201, d)
        links[who] = d["link"]
    rep_phone, boss = Phone(links["rep1"]), Phone(links["owner"])
    own.post("/api/sync/now/")
    names = rep_phone.feed_names()
    check("a phone gets only its own copy of the lists", f"catalog@{rep_phone.p['d']}" in names
          and not any("@" in n and not n.endswith(rep_phone.p["d"]) for n in names), names)
    cat = rep_phone.feed(f"catalog@{rep_phone.p['d']}")
    check("rep's phone shows only his car (55 cones)", [(p["name"], p["stock"]) for p in cat["products"]] == [("قمع", 55.0)], cat)
    custs = rep_phone.feed(f"customers@{rep_phone.p['d']}")
    check("rep's phone shows only his clients", [a["name"] for a in custs["accounts"]] == ["دكان أبو علي"], custs)
    try:
        rep_phone.feed("admin_home", key="c")
        check("a sales phone cannot open the owner's figures", False, "decrypted!")
    except Exception:  # noqa: BLE001
        check("a sales phone cannot open the owner's figures", True)
    home = boss.feed("admin_home", key="a")
    check("the owner's phone opens its figures", isinstance(home, dict) and "today" in home, home)

    paid = rep_phone.sell([{"product": cone["id"], "quantity": 4, "unit_price": "0.5"}],
                          payment={"amount": "2", "currency": "USD", "method": "CASH"}, client="زبون مفرق")
    credit = rep_phone.sell([{"product": cone["id"], "quantity": 2, "unit_price": "0.5"}], client="دكان أبو علي", account=client1["id"])
    own.post("/api/sync/now/")
    status, result = rep_phone.result(paid)
    check("a paid phone sale is booked", status == "accepted", (status, result))
    if result:
        order = own.get(f"/api/orders/sales/{result['order_id']}/")[1]
        check("the phone sale is the rep's and comes from his car", order.get("rep_name") == "rep1" and order.get("car") == car1["id"],
              (order.get("rep_name"), order.get("car")))
    status, _ = rep_phone.result(credit)
    check("a credit phone sale waits for the owner", status == "review", status)
    waiting = boss.feed("admin_review", key="a") or {"actions": []}
    check("the owner's phone lists it", any(a["id"] == credit for a in waiting["actions"]), waiting)
    decision = boss.decide(credit, "approve")
    own.post("/api/sync/now/")
    check("the owner's approval is accepted", boss.result(decision)[0] == "accepted")
    check("the approved sale is booked", rep_phone.result(credit)[0] == "accepted")
    own.post("/api/sync/now/")
    cat = rep_phone.feed(f"catalog@{rep_phone.p['d']}")
    check("his phone's stock follows (55 - 4 - 2 = 49)", cat["products"][0]["stock"] == 49.0, cat["products"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true", help="leave the server running at the end")
    args = ap.parse_args()

    tmp = Path(tempfile.mkdtemp(prefix="e2e-"))
    data = tmp / "data"
    data.mkdir()
    env = {**os.environ, "TRADEOPS_DATA_DIR": str(data), "TRADEOPS_DEBUG": "1", "TRADEOPS_LICENSE_BYPASS": "1",
           "TRADEOPS_NO_SIDECAR": "1", "PYTHONIOENCODING": "utf-8"}
    env.pop("TRADEOPS_SYNC_WORKER", None)  # rounds are triggered with /api/sync/now/ so the run is repeatable
    port, supa_port = free_port(), free_port()
    api, supa = f"http://127.0.0.1:{port}", f"http://127.0.0.1:{supa_port}"
    procs = []
    print(f"e2e: {ROOT.name}  data={data}")
    try:
        mig = subprocess.run([str(PY), "manage.py", "migrate", "--noinput"], cwd=BACKEND, env=env, capture_output=True, text=True)
        if mig.returncode:
            print(mig.stdout[-2000:], mig.stderr[-2000:])
            raise SystemExit("migrate failed")
        log = open(tmp / "server.log", "w", encoding="utf-8")
        procs.append(subprocess.Popen([str(PY), "manage.py", "runserver", f"127.0.0.1:{port}", "--noreload"], cwd=BACKEND, env=env,
                                      stdout=log, stderr=subprocess.STDOUT))
        fake = ROOT / "tools" / "fake_supabase.py"
        if fake.exists():
            procs.append(subprocess.Popen([str(PY), str(fake), str(supa_port)], cwd=ROOT, env=env,
                                          stdout=open(tmp / "supabase.log", "w", encoding="utf-8"), stderr=subprocess.STDOUT))
        if not wait_http(api + "/api/health/"):
            raise SystemExit(f"server did not start, see {tmp / 'server.log'}")
        if fake.exists():
            wait_http(supa + "/rest/v1/feeds")
        os.environ["DJANGO_SETTINGS_MODULE"] = "tradeops.settings"  # sync.crypto only, no Django setup needed
        try:
            run(api, supa)
        except Exception as exc:  # noqa: BLE001 - report and fail, never hide
            import traceback

            traceback.print_exc()
            check("scenario finished without crashing", False, exc)
        print(f"\n{PASSES} passed, {len(FAILS)} failed")
        for name in FAILS:
            print(f"  - {name}")
        if args.keep:
            print(f"\nServer left running at {api} (owner / Owner-Pass1). Press Ctrl+C to stop.")
            while True:
                time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
