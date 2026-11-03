"""Fill an installed TradeOps with realistic demo data (computers, screens, accessories) for showing to customers.

Run it with the project's Python while the app can stay open (close and reopen the app, or press F5, afterwards):

    .venv\\Scripts\\python tools\\seed_demo.py                 # seeds %LOCALAPPDATA%\\TradeOps
    .venv\\Scripts\\python tools\\seed_demo.py --data-dir D:\\demo-data --days 120 --seed 3

What it creates (Arabic, USD): 8 categories, ~29 products, 6 suppliers, purchase orders (received / pending / cancelled,
paid / partial / unpaid), ~28 customers, ~75 sales orders over the last 90 days (finalized with partial/full payments,
plus pending quotes), contractor jobs, monthly expenses, a few low-stock alerts, and a demo company profile if empty.

It goes through the app's own services (receive PO, finalize order, payments), so stock, average cost, profit and reports
are consistent, then back-dates the timestamps so the charts have history. A backup of the database is written first.
It refuses to run on a database that already has products/orders unless you pass --force.
"""
import argparse
import os
import random
import sqlite3
import sys
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

CENT = Decimal("0.01")


def D(value) -> Decimal:
    return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)


# (category, name, cost, price, reorder_threshold, restock_lot)
CATALOG = [
    ("حواسيب", "كمبيوتر محمول 15 إنش", 300, 420, 3, 8),
    ("حواسيب", "كمبيوتر مكتبي كامل", 260, 360, 3, 8),
    ("حواسيب", "ميني كمبيوتر", 140, 210, 3, 8),
    ("شاشات", "شاشة 24 إنش", 90, 135, 4, 12),
    ("شاشات", "شاشة 27 إنش منحنية", 150, 220, 3, 8),
    ("شاشات", "حامل شاشة مزدوج", 18, 32, 4, 12),
    ("ملحقات", "لوحة مفاتيح لاسلكية", 12, 22, 8, 30),
    ("ملحقات", "ماوس لاسلكي", 8, 15, 10, 40),
    ("ملحقات", "سماعات رأس", 14, 26, 6, 25),
    ("ملحقات", "كاميرا ويب HD", 16, 29, 5, 20),
    ("ملحقات", "وسادة ماوس كبيرة", 3, 7, 10, 40),
    ("طباعة", "طابعة ليزر", 140, 210, 2, 6),
    ("طباعة", "طابعة حبر متعددة الوظائف", 95, 150, 2, 6),
    ("طباعة", "علبة حبر أسود", 12, 21, 10, 40),
    ("طباعة", "حزمة ورق A4 (500 ورقة)", 3, 5.5, 30, 150),
    ("شبكات", "راوتر واي فاي", 28, 45, 5, 18),
    ("شبكات", "مقوي إشارة واي فاي", 15, 26, 5, 18),
    ("شبكات", "سويتش 8 منافذ", 20, 34, 4, 14),
    ("شبكات", "كابل شبكة 20 متر", 4, 8, 15, 60),
    ("تخزين", "هارد خارجي 1 تيرا", 55, 80, 5, 16),
    ("تخزين", "ذاكرة فلاش 64 جيجا", 6, 11, 15, 60),
    ("تخزين", "قرص SSD 512 جيجا", 38, 58, 5, 16),
    ("تخزين", "بطاقة ذاكرة 128 جيجا", 9, 16, 10, 40),
    ("كابلات وشواحن", "كابل HDMI 2 متر", 2, 5, 20, 80),
    ("كابلات وشواحن", "شاحن سريع 65 واط", 14, 25, 8, 30),
    ("كابلات وشواحن", "كابل USB-C", 2.5, 6, 20, 80),
    ("كابلات وشواحن", "مشترك كهرباء 5 مخارج", 7, 13, 10, 40),
    ("صوتيات", "مكبر صوت بلوتوث", 22, 38, 5, 18),
    ("صوتيات", "ميكروفون مكتبي", 18, 32, 4, 14),
]

SUPPLIERS = {
    "حواسيب": "شركة الأفق للحاسبات",
    "شاشات": "مؤسسة النخبة للتجهيزات",
    "ملحقات": "مستودعات الأمل للملحقات",
    "طباعة": "شركة سيرين للطباعة",
    "شبكات": "مؤسسة الفجر للشبكات",
    "تخزين": "شركة الأفق للحاسبات",
    "كابلات وشواحن": "مستودعات الأمل للملحقات",
    "صوتيات": "مؤسسة النخبة للتجهيزات",
}

CLIENTS = [
    ("أحمد الخطيب", "0933 214 880", "دمشق - المزة"), ("محمد العلي", "0944 778 120", "دمشق - كفرسوسة"),
    ("خالد الحلبي", "0955 310 442", "حلب - الفرقان"), ("سامر ديب", "0966 120 553", "حمص - الوعر"),
    ("ليلى منصور", "0932 665 004", "اللاذقية - الزراعة"), ("عمر شاهين", "0988 410 776", "حماة - الحاضر"),
    ("رنا الأحمد", "0991 552 301", "دمشق - المالكي"), ("يوسف قاسم", "0933 908 117", "ريف دمشق - جرمانا"),
    ("نور الدين حداد", "0944 250 639", "طرطوس - الكورنيش"), ("هبة الشامي", "0955 881 270", "دمشق - باب توما"),
    ("مزرعة الأمل (عبد الله)", "0966 341 092", "ريف دمشق - الغوطة"), ("مطعم الياسمين", "0988 702 415", "دمشق - الشعلان"),
    ("صيدلية الشفاء", "0933 117 568", "حلب - الشهباء"), ("مدرسة الرواد", "0944 603 227", "حمص - الإنشاءات"),
    ("مخبز السلام", "0955 425 883", "دمشق - ركن الدين"), ("بسام الدرويش", "0966 790 154", "السويداء"),
    ("ورشة النجار", "0991 238 640", "ريف دمشق - دوما"), ("منى العمر", "0932 874 391", "دمشق - الميدان"),
    ("فادي سليمان", "0988 160 725", "اللاذقية - الصليبة"), ("كراج الوفاء", "0933 557 012", "حلب - السريان"),
    ("عيادة د. رامي", "0944 912 308", "دمشق - أبو رمانة"), ("حسن الجمال", "0955 106 947", "درعا - المدينة"),
    ("ماهر عيسى", "0966 483 561", "حمص - الحمراء"), ("سوبرماركت البركة", "0991 075 224", "دمشق - القصاع"),
    ("جمعية الخير", "0932 360 819", "حماة - المرابط"), ("وليد الصباغ", "0988 619 440", "طرطوس - بانياس"),
    ("شركة الإعمار للمقاولات", "0933 701 336", "دمشق - المزرعة"), ("هالة يونس", "0944 285 097", "اللاذقية - الرمل"),
]

EMPLOYEES = [("راتب موظف المبيعات", 600), ("راتب الفني", 450)]


def backup_database(db_path: Path, data_dir: Path) -> Path:
    target_dir = data_dir / "backups"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"before-demo-seed-{datetime.now():%Y%m%d-%H%M%S}.sqlite3"
    src, dst = sqlite3.connect(str(db_path)), sqlite3.connect(str(target))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    default_dir = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TradeOps"
    parser.add_argument("--data-dir", default=str(default_dir), help="TradeOps data folder (default %%LOCALAPPDATA%%\\TradeOps)")
    parser.add_argument("--days", type=int, default=90, help="how many days of history")
    parser.add_argument("--seed", type=int, default=7, help="random seed (same seed = same demo)")
    parser.add_argument("--force", action="store_true", help="allow seeding a database that already has products/orders")
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    os.environ["TRADEOPS_DATA_DIR"] = str(data_dir)
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "tradeops.settings")
    import django

    django.setup()
    from django.conf import settings
    from django.core.management import call_command
    from django.db.models import F

    call_command("migrate", interactive=False, verbosity=0)

    from inventory.models import Category, Product
    from inventory.stock import adjust_stock
    from invoice import services as finance
    from invoice.models import Expense
    from order.models import FreelanceJob, OrderItem, SalesOrder
    from order.services import add_client_payment, finalize_sales_order
    from purchase_order.models import PurchaseOrder, PurchaseOrderItem
    from purchase_order.services import add_po_payment, cancel_purchase_order, receive_purchase_order
    from user.models import CompanyProfile

    if (Product.objects.exists() or SalesOrder.objects.exists()) and not args.force:
        raise SystemExit("This database already has products/orders. Nothing changed. (Use --force to add demo data anyway.)")

    db_path = Path(settings.DB_PATH)
    if db_path.exists() and db_path.stat().st_size > 0:
        print("backup written:", backup_database(db_path, data_dir))

    rng = random.Random(args.seed)
    today = date.today()
    start = today - timedelta(days=args.days)

    def at(day: date, hour: int | None = None) -> datetime:
        return datetime(day.year, day.month, day.day, hour if hour is not None else rng.randint(9, 18), rng.randint(0, 59))

    # ---- catalog -------------------------------------------------------------------
    categories = {}
    products = {}
    meta = {}
    for cat_name, name, cost, price, reorder, lot in CATALOG:
        category = categories.get(cat_name) or Category.objects.get_or_create(name=cat_name)[0]
        categories[cat_name] = category
        product = Product.objects.create(
            name=name, category=category, unit_cost=D(cost), selling_price=D(price),
            current_stock=0, reorder_threshold=reorder,
        )
        products[name] = product
        meta[name] = {"category": cat_name, "lot": lot, "cost": cost}

    # ---- purchase orders -----------------------------------------------------------
    counts = {"po": 0, "so": 0, "exp": 0}

    def make_po(supplier: str, lines: dict, day: date, receive=True, pay: str = "auto"):
        items = [(products[n], q, D(meta[n]["cost"] * rng.uniform(0.97, 1.04))) for n, q in lines.items()]
        total = sum(q * c for _, q, c in items)
        discount = D(rng.choice([0, 0, 0, 25, 50])) if total > 400 else D(0)
        po = PurchaseOrder.objects.create(supplier=supplier, order_date=day, discount=discount)
        for product, qty, cost in items:
            PurchaseOrderItem.objects.create(purchase_order=po, product=product, quantity=qty, unit_cost=cost)
        stamp = at(day)
        if receive:
            receive_purchase_order(po)
        PurchaseOrder.objects.filter(pk=po.pk).update(created_at=stamp, updated_at=stamp)
        po.refresh_from_db()
        age = (today - day).days
        if pay == "auto":
            pay = "full" if age > 30 and rng.random() < 0.9 else rng.choice(["full", "partial", "partial", "none"]) if age > 10 else rng.choice(["partial", "none", "none"])
        due = po.net_total
        if pay == "full":
            first = D(due * Decimal(str(rng.choice([1, 1, 0.6]))))
            add_po_payment(po, first, min(day + timedelta(days=rng.randint(0, 5)), today))
            rest = D(due - first)
            if rest > 0:
                add_po_payment(po, rest, min(day + timedelta(days=rng.randint(8, 25)), today))
        elif pay == "partial":
            add_po_payment(po, D(due * Decimal(str(rng.uniform(0.3, 0.7)))), min(day + timedelta(days=rng.randint(0, 6)), today))
        counts["po"] += 1
        return po

    def lines_for_supplier(supplier: str, scale: float) -> dict:
        lines = {}
        for name, meta_item in meta.items():
            if SUPPLIERS[meta_item["category"]] == supplier:
                lines[name] = max(1, round(meta_item["lot"] * scale * rng.uniform(0.7, 1.2)))
        return lines

    for supplier in sorted(set(SUPPLIERS.values())):
        make_po(supplier, lines_for_supplier(supplier, 2.4), start + timedelta(days=rng.randint(0, 2)), pay="full")

    def ensure_stock(product: Product, needed: int, day: date):
        product.refresh_from_db()
        if product.current_stock >= needed:
            return
        lot = meta[product.name]["lot"]
        qty = max(lot * 2, (needed - product.current_stock) * 3)
        make_po(SUPPLIERS[meta[product.name]["category"]], {product.name: qty}, day - timedelta(days=1))

    # ---- sales orders (chronological, so costs and stock evolve realistically) -------
    def pick(names_qty: dict) -> list:
        return [(products[n], q) for n, q in names_qty.items()]

    def build_order_lines():
        kind = rng.choices(["small", "medium", "large", "parts"], weights=[30, 30, 12, 28])[0]
        jobs = []
        big = [n for n in meta if meta[n]["cost"] >= 90]
        mid = [n for n in meta if 14 <= meta[n]["cost"] < 90]
        small = [n for n in meta if meta[n]["cost"] < 14]
        lines = {}
        if kind == "small":
            lines[rng.choice(mid)] = rng.choice([1, 2])
            lines[rng.choice(small)] = rng.choice([1, 2, 3])
        elif kind == "medium":
            lines[rng.choice(big)] = rng.choice([1, 2])
            for name in rng.sample(mid, 2):
                lines[name] = rng.choice([1, 2, 3])
            lines[rng.choice(small)] = rng.choice([2, 3, 5])
            if rng.random() < 0.5:
                jobs = [("تركيب وإعداد", rng.randint(8, 15), rng.randint(20, 35))]
        elif kind == "large":
            for name in rng.sample(big, 2):
                lines[name] = rng.choice([3, 4, 6])
            for name in rng.sample(mid, 3):
                lines[name] = rng.choice([3, 5, 8])
            lines[rng.choice(small)] = rng.choice([10, 15, 20])
            jobs = [("توصيل وتركيب", rng.randint(15, 30), rng.randint(40, 80)), ("إعداد الشبكة", rng.randint(10, 20), rng.randint(25, 45))]
        else:
            for name in rng.sample(list(meta), rng.randint(1, 3)):
                lines[name] = rng.choice([1, 2, 3]) if meta[name]["cost"] > 20 else rng.choice([5, 10, 20])
        return pick(lines), jobs


    pending_every = 0
    day = start + timedelta(days=3)
    while day <= today:
        weekday = day.weekday()  # Friday=4, Saturday=5 are the quiet days
        rate = 0.12 if weekday == 4 else 0.35 if weekday == 5 else 0.75
        orders_today = sum(1 for _ in range(3) if rng.random() < rate / 1.5)
        for _ in range(orders_today):
            client_name, phone, address = rng.choice(CLIENTS)
            phone = phone.replace(" ", "")  # spaces make Arabic (RTL) text show the digit groups reversed
            lines, jobs = build_order_lines()
            for product, qty in lines:
                ensure_stock(product, qty, day)
            discount = D(0)
            order = SalesOrder.objects.create(client_name=client_name, client_phone=phone, client_address=address)
            gross = Decimal(0)
            for product, qty in lines:
                price = product.selling_price if rng.random() < 0.8 else D(product.selling_price * Decimal(str(rng.choice([0.97, 0.95, 1.03]))))
                OrderItem.objects.create(order=order, product=product, quantity=qty, unit_price=price)
                gross += qty * price
            for job_type, cost, charge in jobs:
                FreelanceJob.objects.create(
                    order=order, job_type=job_type, contractor_name=rng.choice(["م. وائل", "الفني سمير", "ورشة الأمين", "أبو علي للحدادة"]),
                    cost_to_company=D(cost), charge_to_client=D(charge), is_completed=(today - day).days > 3)
                gross += D(charge)
            if gross > 300 and rng.random() < 0.35:
                discount = D(rng.choice([10, 20, 25, 30, 50]))
                SalesOrder.objects.filter(pk=order.pk).update(discount=discount)
            stamp = at(day)
            age = (today - day).days
            keep_pending = (age <= 4 and rng.random() < 0.6) or (age > 20 and rng.random() < 0.04)
            if keep_pending:
                SalesOrder.objects.filter(pk=order.pk).update(date=stamp)
                if rng.random() < 0.3:
                    order.refresh_from_db()
                    add_client_payment(order, D(order.grand_total * Decimal("0.3")), day)
            else:
                finalize_sales_order(order)
                SalesOrder.objects.filter(pk=order.pk).update(date=stamp, finalized_at=stamp + timedelta(hours=rng.randint(1, 30)))
                order.refresh_from_db()
                total = order.grand_total
                scenario = rng.choices(
                    ["full", "partial", "none"],
                    weights=[85, 10, 5] if age > 45 else [60, 25, 15] if age > 15 else [35, 35, 30])[0]
                if scenario == "full":
                    if total > 300 and rng.random() < 0.5:
                        first = D(total * Decimal(str(rng.choice([0.4, 0.5, 0.6]))))
                        add_client_payment(order, first, day)
                        add_client_payment(order, D(total - first), min(day + timedelta(days=rng.randint(3, 20)), today))
                    else:
                        add_client_payment(order, total, min(day + timedelta(days=rng.randint(0, 4)), today))
                elif scenario == "partial":
                    add_client_payment(order, D(total * Decimal(str(rng.uniform(0.3, 0.75)))), min(day + timedelta(days=rng.randint(0, 5)), today))
            counts["so"] += 1
        day += timedelta(days=1)

    # a couple of purchase orders still waiting for delivery, and one cancelled
    make_po(SUPPLIERS["حواسيب"], {"كمبيوتر محمول 15 إنش": 12, "ميني كمبيوتر": 8}, today - timedelta(days=2), receive=False, pay="partial")
    make_po(SUPPLIERS["شاشات"], {"شاشة 24 إنش": 15, "شاشة 27 إنش منحنية": 8}, today - timedelta(days=1), receive=False, pay="none")
    cancelled = make_po(SUPPLIERS["طباعة"], {"طابعة ليزر": 4}, today - timedelta(days=15), receive=False, pay="none")
    cancel_purchase_order(cancelled)

    # ---- expenses ------------------------------------------------------------------
    def expense(day: date, category: str, description: str, amount, type_="EXPENSE"):
        if day <= today:
            Expense.objects.create(type=type_, category=category, description=description, amount=D(amount), date=day)
            counts["exp"] += 1

    month = date(start.year, start.month, 1)
    while month <= today:
        expense(month, "RENT", "إيجار المحل", 450)
        expense(month.replace(day=5), "ELECTRICITY", "فاتورة الكهرباء", rng.randint(70, 135))
        expense(month.replace(day=8), "WATER", "فاتورة المياه", rng.randint(15, 28))
        expense(month.replace(day=10), "UTILITIES", "الإنترنت والاتصالات", 35)
        for label, amount in EMPLOYEES:
            expense(month.replace(day=28), "SALARY", label, amount)
        for _ in range(rng.randint(1, 2)):
            expense(month.replace(day=rng.randint(12, 24)), "MARKETING", rng.choice(["إعلان على وسائل التواصل", "طباعة بروشورات", "لوحة إعلانية"]), rng.randint(60, 240))
        for _ in range(rng.randint(2, 4)):
            expense(month.replace(day=rng.randint(2, 27)), "OTHER", rng.choice(["وقود وتنقلات", "ضيافة ومستلزمات مكتب", "صيانة سيارة التوصيل", "أدوات وعدّة"]), rng.randint(15, 90))
        month = date(month.year + (month.month == 12), (month.month % 12) + 1, 1)
    expense(start + timedelta(days=40), "OTHER_INCOME", "بيع خردة ومواد قديمة", 85, "INCOME")

    # ---- a few low-stock alerts for the demo -----------------------------------------
    for name in ["راوتر واي فاي", "ماوس لاسلكي", "شاحن سريع 65 واط", "سويتش 8 منافذ"]:
        product = Product.objects.get(pk=products[name].pk)
        target = max(0, product.reorder_threshold - 1)
        adjust_stock(product.pk, Decimal(target) - product.current_stock)  # keeps branch levels in step

    # ---- demo company profile (only if the customer has not filled theirs) -------------
    profile, _ = CompanyProfile.objects.get_or_create(pk=1)
    if not profile.name:
        profile.name, profile.phone, profile.phone2, profile.address = (
            "شركة الأفق للتجارة (نسخة تجريبية)", "0115550100", "0999000111", "دمشق - المزة - شارع الجلاء")
        profile.save()

    totals = finance.totals()
    print(f"products {Product.objects.count()} | purchase orders {PurchaseOrder.objects.count()} | sales orders {SalesOrder.objects.count()} "
          f"(finalized {SalesOrder.objects.filter(is_finalized=True).count()}) | expenses {Expense.objects.count()}")
    print(f"revenue {totals['total_revenue']:.2f} | cogs {totals['total_cogs']:.2f} | contractors {totals['total_freelance_costs']:.2f} | "
          f"expenses {totals['total_operational_expenses']:.2f} | net profit {totals['net_profit']:.2f} | cash received {totals['cash_received']:.2f}")
    low = Product.objects.filter(current_stock__lte=F('reorder_threshold')).count()
    print(f"low-stock alerts: {low}")


if __name__ == "__main__":
    main()
