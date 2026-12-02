"""Packs (carton, box ...) on products and the snapshot of the pack used on a document line.

A line is stored in base units (quantity, unit price per base unit) so stock and costs never change;
`pack_name` / `pack_factor` only remember how the user typed it so printouts can say "2 cartons".
"""
from decimal import Decimal

from rest_framework import serializers

from .models import ProductUnit

ONE = Decimal("1")


def validate_pack(product, attrs):
    """Checks the pack snapshot of an item against the product's defined packs."""
    name = (attrs.get("pack_name") or "").strip()
    factor = attrs.get("pack_factor", ONE) or ONE
    if not name:
        attrs["pack_name"], attrs["pack_factor"] = "", ONE
        if factor != ONE:
            raise serializers.ValidationError({"pack_name": "اسم العبوة مطلوب مع معامل التحويل."})
        return attrs
    pack = ProductUnit.objects.filter(product=product, name__iexact=name).first()
    if pack is None or pack.factor != Decimal(str(factor)):
        raise serializers.ValidationError({"pack_name": f"العبوة «{name}» غير معرّفة لهذا المنتج."})
    attrs["pack_name"], attrs["pack_factor"] = pack.name, pack.factor
    return attrs


class ProductPackSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductUnit
        fields = ["id", "name", "factor", "price"]
        read_only_fields = ["id"]
        extra_kwargs = {"id": {"read_only": True}, "name": {"validators": []}}

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("اسم العبوة مطلوب.")
        return value

    def validate_factor(self, value):
        if value <= ONE:
            raise serializers.ValidationError("عدد الوحدات في العبوة يجب أن يكون أكبر من 1.")
        return value


def save_packs(product, packs):
    """Replaces the product's packs with `packs` (list of validated dicts). None = leave as is."""
    if packs is None:
        return
    names = [p["name"].lower() for p in packs]
    if len(set(names)) != len(names):
        raise serializers.ValidationError({"packs": "اسم العبوة مكرر."})
    if len(packs) > 6:
        raise serializers.ValidationError({"packs": "الحد الأقصى 6 عبوات لكل منتج."})
    if not product.allow_decimal and any(p["factor"] != p["factor"].to_integral_value() for p in packs):
        raise serializers.ValidationError({"packs": "هذا المنتج لا يقبل الكسور، فيجب أن تكون العبوة عدداً صحيحاً."})
    product.packs.all().delete()
    ProductUnit.objects.bulk_create([ProductUnit(product=product, **p) for p in packs])
