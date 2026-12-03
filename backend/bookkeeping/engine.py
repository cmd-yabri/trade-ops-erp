"""The books, derived from the source documents.

`auto_entries()` turns every sale, purchase, payment, expense ... into a balanced journal entry (all in USD, the
app's accounting currency). Nothing is stored, so an edited or deleted document changes the books at once.
Stored manual entries and year-closing entries (models.JournalEntry) are added on top.

Not posted (shown as warnings): SYP-only deposits/withdrawals/transfers (no exchange rate is stored for them) and
currency exchanges (they only move money between the boxes). Stock corrections change the real stock but not the
inventory account; the balance sheet shows the difference.
"""
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from inventory.amounts import line_amount

from .models import FiscalYear, GLAccount, JournalEntry

ZERO = Decimal("0")
CENT = Decimal("0.01")


def q(value) -> Decimal:
    return Decimal(value or 0).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass
class Entry:
    """One balanced journal entry. lines = (account key, debit, credit)."""

    date: date
    memo: str
    ref: str
    lines: list = field(default_factory=list)

    def dr(self, key, amount):
        if q(amount) > 0:
            self.lines.append((key, q(amount), ZERO))
        return self

    def cr(self, key, amount):
        if q(amount) > 0:
            self.lines.append((key, ZERO, q(amount)))
        return self


EXPENSE_KEYS = {
    "RENT": "exp_rent", "ELECTRICITY": "exp_utilities", "WATER": "exp_utilities", "UTILITIES": "exp_utilities",
    "SALARY": "exp_salary", "MARKETING": "exp_marketing", "FUEL": "exp_fuel", "MAINTENANCE": "exp_maintenance",
    "OTHER": "exp_other", "STOCK": "inventory", "FREIGHT": "inventory",
}


def cash_key(method) -> str:
    return "shamcash" if method == "SHAMCASH" else "cash"


def auto_entries() -> tuple[list[Entry], list[str]]:
    """Every entry the app's documents imply, plus warnings about what could not be posted."""
    from accounts.models import AccountEntry, AccountPayment  # noqa: PLC0415
    from cashbox.models import BoxEntry, WalletTransfer  # noqa: PLC0415
    from inventory.models import OpeningStock  # noqa: PLC0415
    from invoice.models import Expense  # noqa: PLC0415
    from order.models import ClientPayment, SalesOrder, SalesReturn  # noqa: PLC0415
    from partners.models import PartnerWithdrawal  # noqa: PLC0415
    from purchase_order.models import POPayment, PurchaseOrder, PurchaseReturn  # noqa: PLC0415

    out: list[Entry] = []
    warnings: list[str] = []

    # --- sales -------------------------------------------------------------------------------------
    sales = SalesOrder.objects.filter(is_finalized=True, finalized_at__isnull=False).prefetch_related(
        "items__product", "freelance_jobs")
    for o in sales:
        day = o.finalized_at.date()
        e = Entry(day, f"بيع للعميل {o.client_name}", f"SO-{o.id}")
        e.dr("ar", o.grand_total).dr("sales_discount", o.discount)
        e.cr("sales_goods", o.product_total).cr("sales_services", o.service_total)
        out.append(e)
        cost = Entry(day, f"تكلفة بضاعة SO-{o.id}", f"SO-{o.id}")
        cost.dr("cogs", o.goods_cost).cr("inventory", o.goods_cost)
        jobs = sum((j.cost_to_company for j in o.freelance_jobs.all()), ZERO)
        cost.dr("services_cost", jobs).cr("accrued_services", jobs)
        out.append(cost)

    for r in SalesReturn.objects.select_related("order").prefetch_related("lines"):
        e = Entry(r.date, f"مرتجع مبيعات SO-{r.order_id}", f"SO-{r.order_id}")
        e.dr("sales_returns", r.value).cr("ar", r.value)
        e.dr("inventory", r.cost).cr("cogs", r.cost)
        if not r.refund_to_credit and r.refund_amount > 0:
            e.dr("ar", r.refund_amount).cr(cash_key(r.method), r.refund_amount)
        out.append(e)

    for p in ClientPayment.objects.filter(account_payment__isnull=True).select_related("order"):
        out.append(Entry(p.date, f"دفعة من العميل {p.order.client_name}", f"SO-{p.order_id}")
                   .dr(cash_key(p.method), p.amount).cr("ar", p.amount))

    # --- purchases ---------------------------------------------------------------------------------
    pos = PurchaseOrder.objects.exclude(status="CANCELLED").prefetch_related("items")
    for po in pos:
        items = list(po.items.all())
        total = sum((i.total_cost for i in items), ZERO)
        got = sum((line_amount(i.received_quantity, i.unit_cost, i.pack_factor) for i in items), ZERO)
        if total <= 0 or got <= 0:
            continue
        share = min(got / total, Decimal("1"))
        amount = (po.total_cost - po.discount + po.supplier_transport) * share
        day = po.received_at.date() if po.received_at else po.order_date
        out.append(Entry(day, f"استلام بضاعة من {po.supplier}", f"PO-{po.id}").dr("inventory", amount).cr("ap", amount))

    for r in PurchaseReturn.objects.select_related("purchase_order").prefetch_related("lines"):
        e = Entry(r.date, f"مرتجع مشتريات PO-{r.purchase_order_id}", f"PO-{r.purchase_order_id}")
        e.dr("ap", r.value).cr("inventory", r.value)
        if not r.refund_to_credit and r.refund_amount > 0:
            e.dr(cash_key(r.method), r.refund_amount).cr("ap", r.refund_amount)
        out.append(e)

    for p in POPayment.objects.filter(account_payment__isnull=True).select_related("purchase_order"):
        out.append(Entry(p.payment_date, f"دفعة للمورد {p.purchase_order.supplier}", f"PO-{p.purchase_order_id}")
                   .dr("ap", p.amount).cr(cash_key(p.method), p.amount))

    # stock typed in with a product: owner's goods, unless it was paid from a box (then the STOCK expense books it)
    paid_openings = set(Expense.objects.filter(opening_stock__isnull=False).values_list("opening_stock_id", flat=True))
    for o in OpeningStock.objects.filter(purchase_order__isnull=True).select_related("product"):
        if o.pk not in paid_openings and o.value > 0:
            out.append(Entry(o.date, f"رصيد افتتاحي: {o.product.name}", f"OS-{o.id}").dr("inventory", o.value).cr("capital", o.value))

    # --- wholesale accounts --------------------------------------------------------------------------
    for a in AccountPayment.objects.filter(sales_return__isnull=True, purchase_return__isnull=True).select_related("account"):
        if a.direction == AccountPayment.IN:
            e = Entry(a.date, f"قبض من {a.account.name}", f"AP-{a.id}").dr(cash_key(a.method), a.amount).cr("ar", a.amount)
        else:
            e = Entry(a.date, f"دفع إلى {a.account.name}", f"AP-{a.id}").dr("ap", a.amount).cr(cash_key(a.method), a.amount)
        out.append(e)

    for en in AccountEntry.objects.select_related("account"):
        e = Entry(en.date, en.note or f"قيد على حساب {en.account.name}", f"AE-{en.id}")
        if en.kind == AccountEntry.DEBIT:
            e.dr("ar", en.amount).cr("adjustments", en.amount)
        else:
            side = "ap" if en.account.is_supplier and not en.account.is_customer else "ar"
            e.dr("adjustments", en.amount).cr(side, en.amount)
        out.append(e)

    # --- expenses, income, partners, boxes -------------------------------------------------------------
    for x in Expense.objects.all():
        if x.type == "INCOME":
            out.append(Entry(x.date, x.description, f"EX-{x.id}").dr(cash_key(x.method), x.amount).cr("income_other", x.amount))
        else:
            out.append(Entry(x.date, x.description, f"EX-{x.id}")
                       .dr(EXPENSE_KEYS.get(x.category, "exp_other"), x.amount).cr(cash_key(x.method), x.amount))

    for w in PartnerWithdrawal.objects.select_related("partner"):
        out.append(Entry(w.date, f"سحب الشريك {w.partner.name}", f"PW-{w.id}").dr("drawings", w.amount).cr(cash_key(w.method), w.amount))

    skipped = 0
    for b in BoxEntry.objects.all():
        if b.currency != "USD":
            skipped += 1
            continue
        if b.kind == BoxEntry.DEPOSIT:
            out.append(Entry(b.date, b.note or "إيداع في الصندوق", f"BE-{b.id}").dr(cash_key(b.method), b.amount).cr("capital", b.amount))
        else:
            out.append(Entry(b.date, b.note or "سحب من الصندوق", f"BE-{b.id}").dr("drawings", b.amount).cr(cash_key(b.method), b.amount))
    for t in WalletTransfer.objects.all():
        if t.currency != "USD":
            skipped += 1
            continue
        out.append(Entry(t.date, "تحويل بين النقد وشام كاش", f"WT-{t.id}").dr(cash_key(t.to_method), t.amount).cr(cash_key(t.from_method), t.amount))
    if skipped:
        warnings.append(f"لم تُسجَّل {skipped} حركة بالليرة السورية (إيداع أو سحب أو تحويل) لأن سعر الصرف غير محفوظ لها.")

    out.sort(key=lambda e: (e.date, e.ref))
    return out, warnings


# ---------------------------------------------------------------------------------------------------
@dataclass
class Line:
    date: date
    account_id: int
    debit: Decimal
    credit: Decimal
    memo: str
    ref: str
    kind: str  # AUTO, MANUAL or CLOSING
    entry: str  # entry number shown to the user


def all_lines() -> tuple[list[Line], list[str]]:
    """Auto lines (resolved to accounts) + stored lines, oldest first."""
    accounts = {a.system_key: a for a in GLAccount.objects.exclude(system_key=None)}
    entries, warnings = auto_entries()
    lines: list[Line] = []
    missing = set()
    for n, e in enumerate(entries, 1):
        for key, dr, cr in e.lines:
            acc = accounts.get(key)
            if acc is None:
                missing.add(key)
                continue
            lines.append(Line(e.date, acc.id, dr, cr, e.memo, e.ref, "AUTO", f"A-{n}"))
    if missing:
        warnings.append("حسابات نظام ناقصة (أعد إنشاءها من شجرة الحسابات): " + "، ".join(sorted(missing)))
    for je in JournalEntry.objects.prefetch_related("lines"):
        for ln in je.lines.all():
            lines.append(Line(je.date, ln.account_id, ln.debit, ln.credit, ln.note or je.memo, je.number, je.kind, je.number))
    lines.sort(key=lambda ln: (ln.date, ln.entry))
    return lines, warnings


def year_for(day: date) -> FiscalYear | None:
    return FiscalYear.objects.filter(start__lte=day, end__gte=day).first()


def ensure_fiscal_year() -> FiscalYear:
    """The first year is the calendar year of the first activity (or this year)."""
    first = FiscalYear.objects.order_by("start").first()
    if first is None:
        from invoice.services import first_activity_date  # noqa: PLC0415

        start_day = first_activity_date() or date.today()
        first = FiscalYear.objects.create(name=str(start_day.year), start=date(start_day.year, 1, 1), end=date(start_day.year, 12, 31))
    # keep a year open for today
    last = FiscalYear.objects.order_by("-end").first()
    while last.end < date.today():
        last = _next_year(last)
    return first


def _next_year(prev: FiscalYear) -> FiscalYear:
    start = prev.end + timedelta(days=1)
    try:
        end = date(start.year + 1, start.month, start.day) - timedelta(days=1)
    except ValueError:  # 29 February
        end = date(start.year + 1, 2, 28)
    return FiscalYear.objects.create(name=str(end.year) if start.month == 1 else f"{start.year}/{end.year}", start=start, end=end)


def balances(start: date, end: date, *, own_closing: bool = False) -> dict[int, tuple[Decimal, Decimal]]:
    """{account id: (debit, credit)} for a window.

    Balance-sheet accounts accumulate from the beginning of time; income and expense accounts count only inside
    [start, end] (a fiscal year). The closing entry of the window's own year is left out so the profit still shows.
    """
    types = {a.id: a.type for a in GLAccount.objects.all()}
    lines, _ = all_lines()
    dr: dict[int, Decimal] = defaultdict(lambda: ZERO)
    cr: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for ln in lines:
        if ln.date > end:
            continue
        if ln.kind == JournalEntry.CLOSING and ln.date >= start and not own_closing:
            continue
        if types.get(ln.account_id) in GLAccount.PROFIT_TYPES and ln.date < start:
            continue
        dr[ln.account_id] += ln.debit
        cr[ln.account_id] += ln.credit
    return {i: (dr[i], cr[i]) for i in set(dr) | set(cr)}


def net(account: GLAccount, pair: tuple[Decimal, Decimal]) -> Decimal:
    """Balance in the account's normal direction (positive = normal side)."""
    debit, credit = pair
    return debit - credit if account.debit_normal else credit - debit
