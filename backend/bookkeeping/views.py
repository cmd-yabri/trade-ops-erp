import threading
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from tradeops.errors import BusinessRuleError, ConflictError, require_admin, require_feature

from . import engine
from .chart import ensure_default_chart
from .models import FiscalYear, GLAccount, JournalEntry, JournalLine

ZERO = Decimal("0")


_SETUP_LOCK = threading.Lock()


def _gate(request):
    require_admin(request)
    require_feature("accounting")
    # The page fires several requests at once on first use: set the chart and the year up one at a time.
    with _SETUP_LOCK:
        ensure_default_chart()
        engine.ensure_fiscal_year()


def _day(raw, default=None):
    if not raw:
        return default
    try:
        return datetime.strptime(str(raw)[:10], "%Y-%m-%d").date()
    except ValueError as exc:
        raise BusinessRuleError("تاريخ غير صالح.") from exc


def assert_year_open(day: date) -> None:
    """Nothing may be booked inside a closed fiscal year (the books of that year are final)."""
    closed = FiscalYear.objects.filter(is_closed=True, end__gte=day, start__lte=day).first()
    if closed:
        raise BusinessRuleError(f"التاريخ {day} يقع ضمن السنة المالية المقفلة {closed.name}. أعد فتحها أولاً إن أردت التعديل.")


# --- chart of accounts ------------------------------------------------------------------------------
class AccountSerializer(serializers.ModelSerializer):
    class Meta:
        model = GLAccount
        fields = ["id", "code", "name", "type", "parent", "system_key", "is_active", "notes"]
        read_only_fields = ["system_key"]

    def validate_code(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("رمز الحساب مطلوب.")
        clash = GLAccount.objects.filter(code=value)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("هذا الرمز مستخدم.")
        return value

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("اسم الحساب مطلوب.")
        return value

    def validate(self, attrs):
        parent = attrs.get("parent", self.instance.parent if self.instance else None)
        type_ = attrs.get("type", self.instance.type if self.instance else None)
        if parent is not None:
            if parent.type != type_:
                raise serializers.ValidationError({"parent": "نوع الحساب يجب أن يطابق نوع الحساب الأب."})
            if self.instance and (parent.pk == self.instance.pk or self._is_descendant(parent, self.instance)):
                raise serializers.ValidationError({"parent": "لا يمكن جعل الحساب أباً لنفسه."})
            if parent.lines.exists():
                raise serializers.ValidationError({"parent": "الحساب الأب عليه حركات، اختر حساباً رئيسياً آخر."})
        if self.instance and "type" in attrs and attrs["type"] != self.instance.type and self.instance.lines.exists():
            raise serializers.ValidationError({"type": "لا يمكن تغيير نوع حساب عليه قيود."})
        return attrs

    @staticmethod
    def _is_descendant(node, ancestor):
        while node is not None:
            if node.pk == ancestor.pk:
                return True
            node = node.parent
        return False


def _tree_balances(year):
    """{account id: signed balance (debit - credit)} including every account's children."""
    pairs = engine.balances(year.start, year.end)
    accounts = list(GLAccount.objects.all())
    own = {a.id: pairs.get(a.id, (ZERO, ZERO)) for a in accounts}
    total = {a.id: own[a.id][0] - own[a.id][1] for a in accounts}
    by_id = {a.id: a for a in accounts}
    for a in accounts:  # roll leaves up through their parents
        node = by_id.get(a.parent_id)
        value = own[a.id][0] - own[a.id][1]
        while node is not None:
            total[node.id] += value
            node = by_id.get(node.parent_id)
    return accounts, own, total


def _year_param(request) -> FiscalYear:
    raw = request.query_params.get("year")
    if raw:
        year = FiscalYear.objects.filter(pk=raw).first()
        if year is None:
            raise BusinessRuleError("السنة المالية غير موجودة.")
        return year
    return engine.year_for(date.today()) or FiscalYear.objects.order_by("-end").first()


@api_view(["GET", "POST"])
def account_list(request):
    _gate(request)
    if request.method == "GET":
        year = _year_param(request)
        accounts, own, total = _tree_balances(year)
        has_children = {a.parent_id for a in accounts if a.parent_id}
        rows = [{**AccountSerializer(a).data, "is_group": a.id in has_children, "balance": total[a.id],
                 "debit_normal": a.debit_normal} for a in accounts]
        return Response(rows)
    serializer = AccountSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data, status=status.HTTP_201_CREATED)


@api_view(["PUT", "DELETE"])
def account_detail(request, pk):
    _gate(request)
    account = GLAccount.objects.filter(pk=pk).first()
    if account is None:
        return Response({"detail": "الحساب غير موجود."}, status=404)
    if request.method == "PUT":
        serializer = AccountSerializer(account, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if account.system_key and "type" in serializer.validated_data and serializer.validated_data["type"] != account.type:
            raise BusinessRuleError("لا يمكن تغيير نوع حساب يستخدمه النظام.")
        serializer.save()
        return Response(serializer.data)
    if account.system_key:
        raise ConflictError("هذا حساب يستخدمه النظام في القيود التلقائية، يمكنك تعطيله أو تغيير اسمه فقط.")
    if account.children.exists() or account.lines.exists():
        raise ConflictError("لا يمكن حذف حساب له حسابات فرعية أو قيود. عطّله بدلاً من ذلك.")
    account.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# --- journal ----------------------------------------------------------------------------------------
def _entry_json(entry: JournalEntry) -> dict:
    return {
        "number": entry.number, "id": entry.id, "date": entry.date, "memo": entry.memo, "kind": entry.kind, "ref": entry.number,
        "lines": [{"account": ln.account_id, "account_name": str(ln.account), "debit": ln.debit, "credit": ln.credit, "note": ln.note}
                  for ln in entry.lines.select_related("account")],
    }


class LineInput(serializers.Serializer):
    account = serializers.PrimaryKeyRelatedField(queryset=GLAccount.objects.all())
    debit = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=ZERO, required=False, default=ZERO)
    credit = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=ZERO, required=False, default=ZERO)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class EntryInput(serializers.Serializer):
    date = serializers.DateField()
    memo = serializers.CharField(max_length=300)
    lines = LineInput(many=True)

    def validate_memo(self, value):
        if not value.strip():
            raise serializers.ValidationError("اكتب بيان القيد.")
        return value.strip()

    def validate(self, attrs):
        lines = attrs["lines"]
        if len(lines) < 2:
            raise serializers.ValidationError({"lines": "القيد يحتاج سطرين على الأقل."})
        for ln in lines:
            if (ln["debit"] > 0) == (ln["credit"] > 0):
                raise serializers.ValidationError({"lines": "كل سطر إما مدين أو دائن، وليس الاثنين ولا فارغاً."})
            acc = ln["account"]
            if not acc.is_active:
                raise serializers.ValidationError({"lines": f"الحساب {acc} معطّل."})
            if acc.children.exists():
                raise serializers.ValidationError({"lines": f"الحساب {acc} رئيسي (له حسابات فرعية). اختر حساباً فرعياً."})
        debit = sum((ln["debit"] for ln in lines), ZERO)
        credit = sum((ln["credit"] for ln in lines), ZERO)
        if debit != credit:
            raise serializers.ValidationError({"lines": f"القيد غير متوازن: المدين {debit} والدائن {credit}."})
        return attrs


@api_view(["GET", "POST"])
def journal(request):
    _gate(request)
    if request.method == "POST":
        serializer = EntryInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        assert_year_open(data["date"])
        with transaction.atomic():
            entry = JournalEntry.objects.create(date=data["date"], memo=data["memo"], created_by=request.user.get_username())
            JournalLine.objects.bulk_create([
                JournalLine(entry=entry, account=ln["account"], debit=ln["debit"], credit=ln["credit"], note=ln["note"])
                for ln in data["lines"]])
        return Response(_entry_json(entry), status=status.HTTP_201_CREATED)

    year = _year_param(request)
    start = _day(request.query_params.get("start"), year.start)
    end = _day(request.query_params.get("end"), year.end)
    lines, warnings = engine.all_lines()
    names = {a.id: str(a) for a in GLAccount.objects.all()}
    grouped: dict[str, dict] = {}
    for ln in lines:
        if not (start <= ln.date <= end):
            continue
        g = grouped.setdefault(ln.entry, {"number": ln.entry, "date": ln.date, "memo": ln.memo, "kind": ln.kind, "ref": ln.ref,
                                          "manual_id": None, "lines": []})
        g["lines"].append({"account": ln.account_id, "account_name": names.get(ln.account_id, ""), "debit": ln.debit, "credit": ln.credit})
    for je in JournalEntry.objects.filter(date__gte=start, date__lte=end):
        if je.number in grouped:
            grouped[je.number]["manual_id"] = je.id
            grouped[je.number]["memo"] = je.memo
    rows = sorted(grouped.values(), key=lambda g: (g["date"], g["number"]))
    return Response({"entries": rows, "warnings": warnings, "start": start, "end": end})


@api_view(["DELETE"])
def entry_detail(request, pk):
    _gate(request)
    entry = JournalEntry.objects.filter(pk=pk).first()
    if entry is None:
        return Response({"detail": "القيد غير موجود."}, status=404)
    if entry.kind == JournalEntry.CLOSING:
        raise BusinessRuleError("قيد الإقفال يُحذف بإعادة فتح السنة المالية.")
    assert_year_open(entry.date)
    entry.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# --- ledger, trial balance, statements --------------------------------------------------------------
def _descendants(account: GLAccount) -> set[int]:
    ids = {account.id}
    frontier = [account.id]
    while frontier:
        kids = list(GLAccount.objects.filter(parent_id__in=frontier).values_list("id", flat=True))
        frontier = [k for k in kids if k not in ids]
        ids.update(frontier)
    return ids


@api_view(["GET"])
def ledger(request, pk):
    _gate(request)
    account = GLAccount.objects.filter(pk=pk).first()
    if account is None:
        return Response({"detail": "الحساب غير موجود."}, status=404)
    year = _year_param(request)
    start = _day(request.query_params.get("start"), year.start)
    end = _day(request.query_params.get("end"), year.end)
    ids = _descendants(account)
    lines, _ = engine.all_lines()
    profit = account.type in GLAccount.PROFIT_TYPES
    sign = 1 if account.debit_normal else -1
    opening = ZERO
    rows = []
    running = ZERO
    for ln in lines:
        if ln.account_id not in ids or ln.date > end:
            continue
        if ln.kind == JournalEntry.CLOSING and ln.date >= year.start and ln.date <= year.end:
            continue  # the year's own closing entry stays out so its profit remains visible
        if profit and ln.date < year.start:
            continue
        delta = sign * (ln.debit - ln.credit)
        if ln.date < start:
            opening += delta
            continue
        rows.append({"date": ln.date, "entry": ln.entry, "ref": ln.ref, "memo": ln.memo, "kind": ln.kind,
                     "debit": ln.debit, "credit": ln.credit, "delta": delta})
    running = opening
    for r in rows:
        running += r.pop("delta")
        r["balance"] = running
    return Response({"account": AccountSerializer(account).data, "opening": opening, "rows": rows, "closing": running,
                     "debit_normal": account.debit_normal})


@api_view(["GET"])
def trial_balance(request):
    _gate(request)
    year = _year_param(request)
    accounts, own, total = _tree_balances(year)
    has_children = {a.parent_id for a in accounts if a.parent_id}
    rows = []
    debit_sum = credit_sum = ZERO
    for a in accounts:
        leaf = a.id not in has_children
        bal = total[a.id]
        row = {"id": a.id, "code": a.code, "name": a.name, "type": a.type, "parent": a.parent_id, "is_group": not leaf,
               "debit": bal if bal > 0 else ZERO, "credit": -bal if bal < 0 else ZERO}
        rows.append(row)
        if leaf:
            debit_sum += row["debit"]
            credit_sum += row["credit"]
    return Response({"year": year.id, "start": year.start, "end": year.end, "rows": rows,
                     "debit_total": debit_sum, "credit_total": credit_sum, "balanced": debit_sum == credit_sum})


@api_view(["GET"])
def statements(request):
    _gate(request)
    year = _year_param(request)
    accounts, own, total = _tree_balances(year)
    has_children = {a.parent_id for a in accounts if a.parent_id}

    def section(type_):
        rows = []
        for a in accounts:
            if a.type != type_ or a.id in has_children:
                continue
            value = engine.net(a, own[a.id])
            if value != 0:
                rows.append({"id": a.id, "code": a.code, "name": a.name, "amount": value})
        return rows, sum((r["amount"] for r in rows), ZERO)

    income, income_total = section(GLAccount.INCOME)
    expenses, expense_total = section(GLAccount.EXPENSE)
    profit = income_total - expense_total
    assets, asset_total = section(GLAccount.ASSET)
    liabilities, liability_total = section(GLAccount.LIABILITY)
    equity, equity_total = section(GLAccount.EQUITY)
    equity_total_with_profit = equity_total + profit

    from inventory.models import Product  # noqa: PLC0415

    actual_stock = sum((p.current_stock * p.unit_cost for p in Product.objects.all()), ZERO).quantize(Decimal("0.01"))
    inv = GLAccount.objects.filter(system_key="inventory").first()
    book_stock = engine.net(inv, own.get(inv.id, (ZERO, ZERO))) if inv else ZERO
    _, warnings = engine.all_lines()
    return Response({
        "year": year.id, "start": year.start, "end": year.end,
        "income_statement": {"income": income, "expenses": expenses, "income_total": income_total,
                             "expense_total": expense_total, "net_profit": profit},
        "balance_sheet": {"assets": assets, "liabilities": liabilities, "equity": equity, "profit": profit,
                          "asset_total": asset_total, "liability_total": liability_total,
                          "equity_total": equity_total_with_profit,
                          "balanced": asset_total == liability_total + equity_total_with_profit},
        "stock_check": {"book": book_stock, "actual": actual_stock, "difference": actual_stock - book_stock},
        "warnings": warnings,
    })


# --- fiscal years ------------------------------------------------------------------------------------
def _year_json(y: FiscalYear) -> dict:
    return {"id": y.id, "name": y.name, "start": y.start, "end": y.end, "is_closed": y.is_closed,
            "closed_at": y.closed_at, "closing_profit": y.closing_profit}


@api_view(["GET"])
def years(request):
    _gate(request)
    current = engine.year_for(date.today())
    return Response({"years": [_year_json(y) for y in FiscalYear.objects.all()], "current": current.id if current else None})


@api_view(["PUT"])
def year_detail(request, pk):
    """Change the dates of the first year (e.g. a July-June year) while nothing is closed yet."""
    _gate(request)
    year = FiscalYear.objects.filter(pk=pk).first()
    if year is None:
        return Response({"detail": "السنة المالية غير موجودة."}, status=404)
    if FiscalYear.objects.filter(is_closed=True).exists():
        raise BusinessRuleError("لا يمكن تعديل التواريخ بعد إقفال أي سنة مالية.")
    if year.pk != FiscalYear.objects.order_by("start").first().pk:
        raise BusinessRuleError("يمكن تعديل تواريخ السنة الأولى فقط.")
    start, end = _day(request.data.get("start")), _day(request.data.get("end"))
    if not start or not end or end <= start or (end - start).days > 400:
        raise BusinessRuleError("تواريخ السنة المالية غير منطقية (النهاية بعد البداية بأقل من 13 شهراً).")
    with transaction.atomic():
        FiscalYear.objects.exclude(pk=year.pk).delete()
        year.start, year.end = start, end
        year.name = str(end.year) if start.month == 1 else f"{start.year}/{end.year}"
        year.save()
        engine.ensure_fiscal_year()
    return Response({"years": [_year_json(y) for y in FiscalYear.objects.all()]})


@api_view(["POST"])
def close_year(request, pk):
    _gate(request)
    year = FiscalYear.objects.filter(pk=pk).first()
    if year is None:
        return Response({"detail": "السنة المالية غير موجودة."}, status=404)
    if year.is_closed:
        raise ConflictError("هذه السنة مقفلة مسبقاً.")
    earlier = FiscalYear.objects.filter(is_closed=False, end__lt=year.start).exists()
    if earlier:
        raise BusinessRuleError("أقفل السنوات الأقدم أولاً.")
    if year.end > date.today():
        raise BusinessRuleError(f"لا يمكن إقفال السنة قبل انتهائها ({year.end}).")
    accounts, own, _ = _tree_balances(year)
    retained = GLAccount.objects.get(system_key="retained")
    with transaction.atomic():
        entry = JournalEntry.objects.create(date=year.end, memo=f"إقفال السنة المالية {year.name}", kind=JournalEntry.CLOSING,
                                            fiscal_year=year, created_by=request.user.get_username())
        profit = ZERO
        lines = []
        for a in accounts:
            if a.type not in GLAccount.PROFIT_TYPES:
                continue
            debit, credit = own[a.id]
            diff = debit - credit  # positive = debit balance
            if diff == 0:
                continue
            profit -= diff  # credit balances (income) add to profit
            lines.append(JournalLine(entry=entry, account=a, debit=ZERO if diff > 0 else -diff, credit=diff if diff > 0 else ZERO))
        if profit > 0:
            lines.append(JournalLine(entry=entry, account=retained, credit=profit))
        elif profit < 0:
            lines.append(JournalLine(entry=entry, account=retained, debit=-profit))
        JournalLine.objects.bulk_create(lines)
        year.is_closed, year.closed_at, year.closing_profit = True, timezone.now(), profit
        year.save()
        if not FiscalYear.objects.filter(start__gt=year.end).exists():
            engine._next_year(year)
    return Response({"years": [_year_json(y) for y in FiscalYear.objects.all()], "profit": profit})


@api_view(["POST"])
def reopen_year(request, pk):
    _gate(request)
    year = FiscalYear.objects.filter(pk=pk).first()
    if year is None:
        return Response({"detail": "السنة المالية غير موجودة."}, status=404)
    if not year.is_closed:
        raise ConflictError("هذه السنة غير مقفلة.")
    if FiscalYear.objects.filter(is_closed=True, start__gt=year.start).exists():
        raise BusinessRuleError("أعد فتح السنة الأحدث أولاً.")
    with transaction.atomic():
        JournalEntry.objects.filter(kind=JournalEntry.CLOSING, fiscal_year=year).delete()
        year.is_closed, year.closed_at, year.closing_profit = False, None, None
        year.save()
    return Response({"years": [_year_json(y) for y in FiscalYear.objects.all()]})
