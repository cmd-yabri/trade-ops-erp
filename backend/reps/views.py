"""Following up sales reps: the owner's view of each rep, and a rep's view of himself."""
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal

from django.db import transaction
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from order.models import SalesOrder
from tradeops.errors import BusinessRuleError, require_admin, require_feature
from user.models import Role, User

from .models import RepProfile
from .scope import rep_user

ZERO = Decimal("0")
CENT = Decimal("0.01")


def q(value) -> Decimal:
    return Decimal(value or 0).quantize(CENT)


def _day(raw, default):
    if not raw:
        return default
    try:
        return datetime.strptime(str(raw)[:10], "%Y-%m-%d").date()
    except ValueError as exc:
        raise BusinessRuleError("تاريخ غير صالح.") from exc


def _window(request):
    today = date.today()
    start = _day(request.query_params.get("start"), today.replace(day=1))
    end = _day(request.query_params.get("end"), today)
    if end < start:
        raise BusinessRuleError("تاريخ النهاية قبل البداية.")
    return start, end


def _orders_of(user):
    return list(SalesOrder.objects.filter(rep=user).select_related("account").prefetch_related(
        "items__product", "freelance_jobs", "payments", "returns__lines"))


def stats(user, start: date, end: date, *, with_profit: bool = False) -> dict:
    """Sales, collections and debt of one rep inside [start, end] (debt = everything still open today)."""
    orders = _orders_of(user)
    sold = [o for o in orders if o.is_finalized and o.finalized_at and start <= o.finalized_at.date() <= end]
    collected = sum((p.amount for o in orders for p in o.payments.all() if start <= p.date <= end), ZERO)
    debt = sum((o.remaining for o in orders if o.is_finalized), ZERO)
    clients = {("a", o.account_id) if o.account_id else ("n", o.client_name.strip()) for o in orders}
    last_sale = max((o.finalized_at for o in orders if o.finalized_at), default=None)
    last_payment = max((p.created_at for o in orders for p in o.payments.all() if p.created_at), default=None)
    data = {
        "orders": len(sold),
        "sales": q(sum((o.net_total for o in sold), ZERO)),
        "collected": q(collected),
        "debt": q(debt),
        "open_orders": sum(1 for o in orders if not o.is_finalized),
        "clients": len(clients),
        "last_sale_at": last_sale,
        "last_payment_at": last_payment,
    }
    if with_profit:
        data["profit"] = q(sum((o.profit for o in sold), ZERO))
    return data


def _car_stock(car, *, cost: bool):
    if car is None:
        return []
    rows = []
    for level in car.levels.select_related("product").filter(quantity__gt=0).order_by("product__name"):
        p = level.product
        row = {"product": p.id, "name": p.name, "unit": p.unit, "quantity": level.quantity,
               "price": p.selling_price, "value_at_price": q(level.quantity * p.selling_price)}
        if cost:
            row["value_at_cost"] = q(level.quantity * p.unit_cost)
        rows.append(row)
    return rows


def _profile(user) -> RepProfile:
    profile, _ = RepProfile.objects.get_or_create(user=user)
    return profile


def _profile_json(user) -> dict:
    p = _profile(user)
    return {"id": str(user.id), "username": user.username, "name": f"{user.first_name} {user.last_name}".strip() or user.username,
            "is_active": user.is_active, "phone": p.phone, "notes": p.notes, "monthly_target": p.monthly_target,
            "car": p.car_id, "car_name": p.car.name if p.car else ""}


def _progress(target, sales_this_month):
    return float(min(sales_this_month / target, Decimal("9.99"))) if target and target > 0 else None


# --- the rep himself ------------------------------------------------------------------------------------
@api_view(["GET"])
def my_summary(request):
    user = rep_user(request)
    if user is None:
        raise BusinessRuleError("هذه الصفحة للمندوبين فقط.")
    today = date.today()
    month = stats(user, today.replace(day=1), today)
    profile = _profile(user)
    return Response({
        "profile": _profile_json(user),
        "today": stats(user, today, today),
        "month": month,
        "target": profile.monthly_target,
        "progress": _progress(profile.monthly_target, month["sales"]),
        "car_stock": _car_stock(profile.car, cost=False),
    })


# --- the owner's follow-up -----------------------------------------------------------------------------
def _reps():
    return User.objects.filter(role=Role.REP).order_by("first_name", "username")


@api_view(["GET"])
def rep_list(request):
    require_admin(request)
    start, end = _window(request)
    today = date.today()
    out = []
    for user in _reps():
        profile = _profile(user)
        period = stats(user, start, end, with_profit=True)
        month = period if (start, end) == (today.replace(day=1), today) else stats(user, today.replace(day=1), today)
        out.append({**_profile_json(user), "period": period, "month_sales": month["sales"],
                    "progress": _progress(profile.monthly_target, month["sales"])})
    return Response({"start": start, "end": end, "reps": out})


class ProfileInput(serializers.Serializer):
    car = serializers.IntegerField(required=False, allow_null=True)
    monthly_target = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=ZERO, required=False)
    phone = serializers.CharField(max_length=50, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=300, required=False, allow_blank=True)


@api_view(["GET", "PUT"])
def rep_detail(request, pk):
    require_admin(request)
    user = _reps().filter(pk=pk).first()
    if user is None:
        return Response({"detail": "المندوب غير موجود."}, status=status.HTTP_404_NOT_FOUND)
    if request.method == "PUT":
        s = ProfileInput(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        profile = _profile(user)
        with transaction.atomic():
            if "car" in d:
                if d["car"] is not None:
                    require_feature("cars")
                    from locations.models import Car  # noqa: PLC0415

                    car = Car.objects.filter(pk=d["car"], is_active=True).first()
                    if car is None:
                        raise BusinessRuleError("السيارة غير موجودة أو غير فعّالة.")
                    taken = RepProfile.objects.filter(car=car).exclude(pk=profile.pk).select_related("user").first()
                    if taken:
                        raise BusinessRuleError(f"هذه السيارة مخصّصة للمندوب {taken.user.first_name or taken.user.username}.")
                    profile.car = car
                else:
                    profile.car = None
            for field in ("monthly_target", "phone", "notes"):
                if field in d:
                    setattr(profile, field, d[field])
            profile.save()

    start, end = _window(request)
    profile = _profile(user)
    orders = _orders_of(user)
    # per day inside the window
    days: dict[date, dict] = defaultdict(lambda: {"sales": ZERO, "collected": ZERO, "orders": 0})
    for o in orders:
        if o.is_finalized and o.finalized_at and start <= o.finalized_at.date() <= end:
            d = days[o.finalized_at.date()]
            d["sales"] += o.net_total
            d["orders"] += 1
        for p in o.payments.all():
            if start <= p.date <= end:
                days[p.date]["collected"] += p.amount
    series = []
    cursor = start
    while cursor <= end and (end - start).days <= 366:
        d = days.get(cursor, {"sales": ZERO, "collected": ZERO, "orders": 0})
        series.append({"date": cursor, "sales": q(d["sales"]), "collected": q(d["collected"]), "orders": d["orders"]})
        cursor += timedelta(days=1)
    # clients with what they owe
    by_client: dict = {}
    for o in orders:
        key = ("a", o.account_id) if o.account_id else ("n", o.client_name.strip())
        c = by_client.setdefault(key, {"name": o.account.name if o.account_id else o.client_name, "account": o.account_id,
                                       "orders": 0, "total": ZERO, "paid": ZERO, "debt": ZERO})
        if o.is_finalized:
            c["orders"] += 1
            c["total"] += o.net_total
            c["paid"] += o.total_paid
            c["debt"] += o.remaining
    clients = sorted(({**c, "total": q(c["total"]), "paid": q(c["paid"]), "debt": q(c["debt"])} for c in by_client.values()),
                     key=lambda c: (-c["debt"], c["name"]))
    recent = [{"id": o.id, "client": o.client_name, "date": (o.finalized_at or o.date), "finalized": o.is_finalized,
               "total": q(o.net_total), "paid": q(o.total_paid), "remaining": q(o.remaining)}
              for o in sorted(orders, key=lambda o: (o.finalized_at or o.date, o.id), reverse=True)[:40]]
    today = date.today()
    month = stats(user, today.replace(day=1), today, with_profit=True)
    return Response({
        "profile": _profile_json(user),
        "start": start, "end": end,
        "period": stats(user, start, end, with_profit=True),
        "month": month,
        "target": profile.monthly_target,
        "progress": _progress(profile.monthly_target, month["sales"]),
        "series": series,
        "clients": clients,
        "orders": recent,
        "car_stock": _car_stock(profile.car, cost=True),
    })
