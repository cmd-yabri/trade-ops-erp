from decimal import Decimal

from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from inventory.stock import default_branch
from tradeops.errors import require_admin, require_feature

from . import services
from user.models import FeatureSettings

from .models import BoxEntry, Exchange


def _branch(request):
    value = request.query_params.get("branch", "")
    return int(value) if value.isdigit() else None


class EntrySerializer(serializers.Serializer):
    currency = serializers.ChoiceField(choices=services.CURRENCIES)
    method = serializers.ChoiceField(choices=services.METHODS, required=False, default="CASH")
    kind = serializers.ChoiceField(choices=[BoxEntry.DEPOSIT, BoxEntry.WITHDRAWAL])
    amount = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=Decimal("0.01"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)
    date = serializers.DateField(required=False)
    branch = serializers.IntegerField(required=False, allow_null=True)


class TransferSerializer(serializers.Serializer):
    currency = serializers.ChoiceField(choices=services.CURRENCIES)
    from_method = serializers.ChoiceField(choices=services.METHODS)
    to_method = serializers.ChoiceField(choices=services.METHODS)
    amount = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=Decimal("0.01"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)
    date = serializers.DateField(required=False)
    branch = serializers.IntegerField(required=False, allow_null=True)


class ExchangeSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=services.METHODS, required=False, default="CASH")
    from_currency = serializers.ChoiceField(choices=services.CURRENCIES)
    from_amount = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=Decimal("0.01"))
    rate = serializers.DecimalField(max_digits=14, decimal_places=4, min_value=Decimal("0.0001"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)
    date = serializers.DateField(required=False)
    branch = serializers.IntegerField(required=False, allow_null=True)


class MovementEditSerializer(serializers.Serializer):
    ref = serializers.CharField(max_length=80)
    currency = serializers.ChoiceField(choices=services.CURRENCIES)
    amount = serializers.DecimalField(max_digits=16, decimal_places=2, min_value=Decimal("0.01"))
    date = serializers.DateField()
    note = serializers.CharField(required=False, allow_blank=True, max_length=300)
    rate = serializers.DecimalField(max_digits=14, decimal_places=4, min_value=Decimal("0.0001"),
                                    required=False, allow_null=True)


@api_view(["GET"])
def boxes(request):
    require_admin(request)
    require_feature("money_boxes")
    rows = services.summary(_branch(request))
    if not FeatureSettings.current().shamcash:  # wallet switched off in Settings: only the cash boxes are shown
        rows = [r for r in rows if r["method"] == "CASH"]
    return Response(rows)


@api_view(["GET"])
def statement(request):
    require_admin(request)
    require_feature("money_boxes")
    currency = request.query_params.get("currency", "USD")
    method = request.query_params.get("method", "CASH")
    if currency not in services.CURRENCIES or method not in services.METHODS:
        return Response({"detail": "عملة غير معروفة."}, status=status.HTTP_400_BAD_REQUEST)
    rows = services.movements(currency, _branch(request), method=method)
    running = Decimal("0")
    for row in rows:  # running balance, oldest first
        running += row["amount"]
        row["balance"] = running
    return Response(list(reversed(rows))[:500])


@api_view(["POST"])
def add_entry(request):
    require_admin(request)
    require_feature("money_boxes")
    s = EntrySerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    if d["method"] != "CASH":
        require_feature("shamcash")
    services.add_entry(d["currency"], d["kind"], d["amount"], d.get("note", ""), d.get("date"),
                       d.get("branch") or default_branch().pk, d["method"])
    return Response(status=status.HTTP_201_CREATED)


@api_view(["POST"])
def wallet_transfer(request):
    """Move money between the cash box and the ShamCash wallet."""
    require_admin(request)
    require_feature("money_boxes")
    require_feature("shamcash")
    s = TransferSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    services.transfer_between(d["currency"], d["from_method"], d["to_method"], d["amount"], d.get("note", ""),
                              d.get("date"), d.get("branch") or default_branch().pk)
    return Response(status=status.HTTP_201_CREATED)


@api_view(["PUT"])
def edit_movement(request):
    require_admin(request)
    require_feature("money_boxes")
    serializer = MovementEditSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    services.edit_movement(
        data["ref"], data["currency"], data["amount"], data["date"], data.get("note", ""),
        data.get("rate"),
    )
    return Response(status=status.HTTP_200_OK)


@api_view(["GET", "POST"])
def exchanges(request):
    require_admin(request)
    require_feature("money_boxes")
    if request.method == "GET":
        return Response([
            {"id": e.id, "from_currency": e.from_currency, "to_currency": e.to_currency,
             "from_amount": e.from_amount, "to_amount": e.to_amount, "rate": e.rate, "note": e.note,
             "date": e.date, "method": e.method}
            for e in Exchange.objects.order_by("-date", "-id")[:100]
        ])
    s = ExchangeSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    if d["method"] != "CASH":
        require_feature("shamcash")
    swap = services.exchange(d["from_currency"], d["from_amount"], d["rate"], d.get("note", ""),
                             d.get("date"), d.get("branch") or default_branch().pk, d["method"])
    return Response({"to_currency": swap.to_currency, "to_amount": swap.to_amount}, status=status.HTTP_201_CREATED)
